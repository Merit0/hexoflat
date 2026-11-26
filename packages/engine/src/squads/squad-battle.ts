import { dimensionOfTokenType } from '../dimensions/dimensions';
import type { DomainEvent } from '../commands/types';
import type HexMapModel from '../map/models/hex-map-model';
import {
  BATTLE_CREATURES,
  battleItem,
  battleItemOfHexobject,
  hexobjectOfBattleItem,
} from '../battle/battle-catalogue';
import type { BattleCreature, BattleEquipment, BattleState } from '../battle/battle-state';
import { battlefieldSeed, generateBattlefield, type Battlefield } from '../battle/battlefield';
import {
  approachDirection,
  deployBattle,
  type Deployment,
  type Vector,
} from '../battle/battlefield-setup';
import { BATTLE_RULES, type BattleRules } from '../battle/battle-content';
import { startBattle } from '../battle/start-battle';
import type { Engagement } from './engagement';
import { findSquad } from './squad-state';
import { loadoutFromInventory } from './inventory-loadout';
import type { InventoryState } from '../inventory/inventory-state';
import { consumeFromDraft, type IInventoryDraft } from '../inventory/apply-stock';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { done, refuse, type Outcome, type SquadWorld } from './squad-actions';

export interface HeroLoadout {
  id: string;
  hearts: number;
  maxHearts?: number;
  weapon: BattleEquipment | null;
  shield: BattleEquipment | null;
  bag: BattleEquipment[];
  equipment?: BattleEquipment[];
}

function itemFrom(source: BattleEquipment | null) {
  const key = source ? battleItemOfHexobject(source.key) : null;
  return key
    ? { ...battleItem(key), ...(source?.token ? { token: structuredClone(source.token) } : {}) }
    : null;
}

export function heroBattleCreature(loadout: HeroLoadout): BattleCreature {
  const def = BATTLE_CREATURES.hero;
  const hp = Math.max(1, Math.round(loadout.hearts * 2));
  const maxHp = Math.max(hp, Math.round((loadout.maxHearts ?? loadout.hearts) * 2));
  return {
    id: loadout.id,
    side: 'heroes',
    kind: 'hero',
    pos: { q: 0, r: 0 },
    hp,
    maxHp,
    weight: def.weight,
    force: def.force,
    hands: { right: itemFrom(loadout.weapon), left: itemFrom(loadout.shield) },
    bag: loadout.bag.map(itemFrom).filter((item) => item !== null),
    ...(loadout.equipment ? { equipment: structuredClone(loadout.equipment) } : {}),
  };
}

export function withInventoryLoadout(
  creature: BattleCreature,
  inventory: InventoryState | undefined,
): BattleCreature {
  if (!inventory || inventory.heroId !== creature.id) return creature;
  const loadout = loadoutFromInventory(inventory, creature.hp / 2, creature.maxHp / 2);
  const { hands, bag, equipment } = heroBattleCreature(loadout);
  return { ...creature, hands, bag, equipment };
}

export interface SquadBattlePlan {
  battleId: string;
  field: Battlefield;
  direction: Vector;
  deployment: Deployment;
}

export function planSquadBattle(
  map: HexMapModel,
  engagement: Pick<Engagement, 'squadId' | 'ambush' | 'heroAt'>,
  heroes: BattleCreature[],
): SquadBattlePlan {
  const placed = findSquad(map, engagement.squadId);
  if (!placed) throw new Error(`Unknown squad on this board: ${engagement.squadId}`);
  const { squad, tile } = placed;
  const def = squad.creature.squad;
  const attempt = squad.creature.attempts ?? 0;
  const field = generateBattlefield(def.battlefieldBiome, battlefieldSeed(squad.id, attempt));
  const direction = approachDirection(tile.coordinates, engagement.heroAt);
  const battleId = `${squad.id}#${attempt}`;
  const deployment = deployBattle({
    battleId,
    field,
    heroes,
    members: def.members,
    direction,
    ambush: engagement.ambush,
  });
  return { battleId, field, direction, deployment };
}

function itemKeys(creature: BattleCreature): string[] {
  return [creature.hands.right, creature.hands.left, ...creature.bag]
    .filter((item) => item !== null)
    .map((item) => item.key);
}

export function startItemsOf(heroes: BattleCreature[]): Record<string, string[]> {
  return Object.fromEntries(heroes.map((hero) => [hero.id, itemKeys(hero)]));
}

function consumedItems(before: string[], after: string[]): string[] {
  const left = [...after];
  const consumed: string[] = [];
  for (const key of before) {
    const index = left.indexOf(key);
    if (index >= 0) left.splice(index, 1);
    else consumed.push(key);
  }
  return consumed
    .map((key) => hexobjectOfBattleItem(key))
    .filter((key): key is string => key !== null);
}

export interface HeroBattleSummary {
  id: string;
  hearts: number;
  consumed: string[];
}

export function heroSummaries(battle: BattleState, engagement: Engagement): HeroBattleSummary[] {
  return battle.creatures
    .filter((c) => c.side === 'heroes')
    .map((hero) => ({
      id: hero.id,
      hearts: hero.hp / 2,
      consumed: consumedItems(engagement.startItems[hero.id] ?? [], itemKeys(hero)),
    }));
}

export function enemiesIn(battle: BattleState): number {
  return battle.creatures.filter((c) => c.side === 'enemies').length;
}

export function beginBattle(
  world: SquadWorld,
  heroes: BattleCreature[],
  rules: BattleRules = BATTLE_RULES,
): Outcome {
  const engagement = world.engagement;
  if (!engagement) return refuse('NO_ENGAGEMENT');
  if (world.battle) return refuse('BATTLE_OPEN');
  if (!findSquad(world.map, engagement.squadId)) return refuse('UNKNOWN_SQUAD');
  if (!world.loot) throw new Error('NO_SERVER_SECRET');
  const fighters = heroes.map((hero) => withInventoryLoadout(hero, world.inventory));
  const plan = planSquadBattle(world.map, engagement, fighters);
  const setup = {
    ...plan.deployment.setup,
    taskHistory: world.knowledge?.history ?? {},
    tokenSecret: { seed: world.loot.seed, mapId: world.loot.sourceId },
  };
  const result = startBattle(setup, rules);
  if (world.loot.dropContext) result.battle.dropContext = { ...world.loot.dropContext };
  world.battle = result.battle;
  engagement.startItems = startItemsOf(fighters);
  return done(result.events);
}

export function spendBattleConsumables(
  draft: IInventoryDraft,
  summaries: HeroBattleSummary[],
): void {
  for (const summary of summaries) {
    if (draft.current?.heroId !== summary.id) continue;
    for (const key of summary.consumed) consumeFromDraft(draft, key as THexobjectKey, 1);
  }
}

export function closeBattle(world: SquadWorld): Outcome {
  const { battle, engagement } = world;
  if (!engagement) return refuse('NO_ENGAGEMENT');
  if (!battle || !battle.outcome) return refuse('BATTLE_NOT_ENDED');
  const placed = findSquad(world.map, engagement.squadId);
  if (!placed) return refuse('UNKNOWN_SQUAD');
  const { squad, tile } = placed;
  const events: DomainEvent[] = [];
  const dropContext = battle.dropContext ?? world.loot?.dropContext;
  const victory = battle.outcome === 'victory';
  if (victory) {
    tile.hexobject = null;
    events.push({ type: 'SQUAD_DEFEATED', payload: { squadId: squad.id } });
  } else {
    squad.creature.attempts = (squad.creature.attempts ?? 0) + 1;
  }
  const heroes = heroSummaries(battle, engagement);
  events.push({
    type: 'BATTLE_CLOSED',
    payload: {
      squadId: squad.id,
      outcome: battle.outcome,
      heroAt: { ...engagement.heroAt },
      heroes,
      kills: victory ? enemiesIn(battle) : 0,
      ...(dropContext ? { dimension: dimensionOfTokenType(dropContext.tokenType) } : {}),
    },
  });
  const draft: IInventoryDraft = { current: world.inventory, events: [] };
  spendBattleConsumables(draft, heroes);
  world.inventory = draft.current;
  events.push(...draft.events);
  world.battle = undefined;
  world.engagement = undefined;
  return done(events);
}
