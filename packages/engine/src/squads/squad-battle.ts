import { dimensionOfTokenType } from '../dimensions/dimensions';
import type { DomainEvent } from '../commands/types';
import type HexMapModel from '../map/models/hex-map-model';
import {
  BATTLE_CREATURES,
  battleItem,
  battleItemOfHexobject,
  hexobjectOfBattleItem,
} from '../battle/battle-catalogue';
import type {
  BattleCreature,
  BattleCreatureView,
  BattleEquipment,
  BattlePlacement,
  BattleState,
} from '../battle/battle-state';
import {
  battleRngSeed,
  battlefieldSeed,
  generateBattlefield,
  type Battlefield,
  type BattlefieldOpener,
} from '../battle/battlefield';
import {
  approachDirection,
  deployBattle,
  type Deployment,
  type Vector,
} from '../battle/battlefield-setup';
import { BATTLE_RULES, type BattleRules } from '../battle/battle-content';
import { GameBoards } from '../world/game-boards';
import { startBattle } from '../battle/start-battle';
import type { Engagement } from './engagement';
import { engagedSquads, type PlacedSquad } from './squad-state';
import { loadoutFromInventory } from './inventory-loadout';
import type { InventoryState } from '../inventory/inventory-state';
import type { ChestLootContext } from '../chests/plan-chest-loot';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import type { TMapTier } from '../tokens/token-keys';
import { done, refuse, type Outcome, type SquadWorld } from './squad-actions';
import { BATTLE_CENTRE } from '../battle/hex-battle-geom';
import { battleBoardMapId } from '../battle/battle-field';
import { changeTokenState, removeToken } from '../world/token-commands';
import { sha256Hex } from '../utils/hash/sha256';
import {
  hpOf,
  maxHpOf,
  newParticipant,
  participantsOf,
  type ParticipantTraits,
} from '../battle/participants';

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

export function heroBattleCreature(loadout: HeroLoadout): BattleCreatureView {
  const def = BATTLE_CREATURES.hero;
  const hp = Math.max(1, Math.round(loadout.hearts * 2));
  const maxHp = Math.max(hp, Math.round((loadout.maxHearts ?? loadout.hearts) * 2));
  const traits: ParticipantTraits = {
    id: loadout.id,
    side: 'heroes',
    kind: 'hero',
    weight: def.weight,
    force: def.force,
    hands: { right: itemFrom(loadout.weapon), left: itemFrom(loadout.shield) },
    bag: loadout.bag.map(itemFrom).filter((item) => item !== null),
    ...(loadout.equipment ? { equipment: structuredClone(loadout.equipment) } : {}),
  };
  return newParticipant(traits, BATTLE_CENTRE, hp, maxHp);
}

export function withInventoryLoadout(
  creature: BattleCreatureView,
  inventory: InventoryState | undefined,
): BattleCreatureView {
  if (!inventory || inventory.heroId !== creature.id) return creature;
  const loadout = loadoutFromInventory(inventory, hpOf(creature) / 2, maxHpOf(creature) / 2);
  const { hands, bag, equipment } = heroBattleCreature(loadout);
  return { ...creature, hands, bag, equipment };
}

export interface SquadBattlePlan {
  battleId: string;
  field: Battlefield;
  direction: Vector;
  placement: BattlePlacement;
  deployment: Deployment;
}

export function planSquadBattle(
  map: HexMapModel,
  engagement: Pick<Engagement, 'squadId' | 'squadIds' | 'ambush' | 'heroAt'>,
  heroes: BattleCreatureView[],
  worldSeed: string,
): SquadBattlePlan {
  const groups = engagedSquads(map, engagement);
  if (!groups) throw new Error(`Unknown squad in engagement: ${engagement.squadId}`);
  return deploySquads(groups, engagement, heroes, worldSeed);
}

export function squadBattleId(worldSeed: string, groups: readonly PlacedSquad[]): string {
  const attempts = groups.map(({ squad }) => [squad.id, squad.creature.attempts ?? 0]);
  return `battle:${sha256Hex(JSON.stringify([worldSeed, attempts])).slice(0, 16)}`;
}

export function squadFieldSeed(groups: readonly PlacedSquad[]): string {
  const { squad } = groups[0];
  if (groups.length === 1) return battlefieldSeed(squad.id, squad.creature.attempts ?? 0);
  const label = groups.map(({ squad }) => `${squad.id}#${squad.creature.attempts ?? 0}`).join('+');
  return battlefieldSeed(label, 0);
}

export function battlePlacementOf(
  groups: readonly PlacedSquad[],
  engagement: Pick<Engagement, 'ambush' | 'heroAt'>,
): BattlePlacement {
  const { squad, tile } = groups[0];
  return {
    biome: squad.creature.squad.battlefieldBiome,
    direction: approachDirection(tile.coordinates, engagement.heroAt),
    ambush: engagement.ambush,
  };
}

const generateField: BattlefieldOpener = ({ biome, seed, boardId }) =>
  generateBattlefield(biome, seed, boardId);

function deploySquads(
  groups: readonly PlacedSquad[],
  engagement: Pick<Engagement, 'ambush' | 'heroAt'>,
  heroes: BattleCreatureView[],
  worldSeed: string,
  openField: BattlefieldOpener = generateField,
): SquadBattlePlan {
  const battleId = squadBattleId(worldSeed, groups);
  const seed = squadFieldSeed(groups);
  const placement = battlePlacementOf(groups, engagement);
  const field = openField({
    kind: 'BATTLE',
    biome: placement.biome,
    seed,
    boardId: battleBoardMapId(battleId),
  });
  const { direction, ambush } = placement;
  const deployment = deployBattle({
    battleId,
    field,
    heroes,
    members: groups.flatMap(({ squad }) => squad.creature.squad.members),
    direction,
    ambush,
  });
  return { battleId, field, direction, placement, deployment };
}

type SquadLootTier = (key: THexobjectKey) => TMapTier | null;

function applyBattleLoot(
  battle: BattleState,
  groups: PlacedSquad[],
  context: ChestLootContext['dropContext'],
  tierOf: SquadLootTier,
): void {
  if (!context) return;
  if (groups.length === 1) {
    battle.dropContext = {
      ...context,
      mapTier: tierOf(groups[0].squad.hexobjectKey) ?? context.mapTier,
    };
    return;
  }
  battle.dropContext = { ...context };
  const tiers = groups.flatMap(({ squad }) => {
    const tier = tierOf(squad.hexobjectKey);
    return squad.creature.squad.members.map(() => tier);
  });
  const enemies = participantsOf(battle).filter(({ side }) => side === 'enemies');
  const overrides = enemies.flatMap(({ id }, index) => {
    const tier = tiers[index];
    return tier === null ? [] : [[id, tier] as const];
  });
  if (overrides.length) battle.enemyLootTiers = Object.fromEntries(overrides);
}

function itemKeys(creature: BattleCreature): string[] {
  return [creature.hands.right, creature.hands.left, ...creature.bag]
    .filter((item) => item !== null)
    .map((item) => item.key);
}

export function startItemsOf(heroes: BattleCreatureView[]): Record<string, string[]> {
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
  return consumed.map((key) => hexobjectOfBattleItem(key)).filter((key) => key !== null);
}

export interface HeroBattleSummary {
  id: string;
  hearts: number;
  consumed: string[];
}

export function heroSummaries(battle: BattleState, engagement: Engagement): HeroBattleSummary[] {
  return participantsOf(battle)
    .filter((c) => c.side === 'heroes')
    .map((hero) => ({
      id: hero.id,
      hearts: hpOf(hero) / 2,
      consumed: consumedItems(engagement.startItems[hero.id] ?? [], itemKeys(hero)),
    }));
}

export function enemiesIn(battle: BattleState): number {
  return participantsOf(battle).filter((c) => c.side === 'enemies').length;
}

export function beginBattle(
  world: SquadWorld,
  heroes: BattleCreatureView[],
  rules: BattleRules = BATTLE_RULES,
  tierOf: SquadLootTier = () => null,
): Outcome {
  const engagement = world.engagement;
  if (!engagement) return refuse('NO_ENGAGEMENT');
  if (world.battle) return refuse('BATTLE_OPEN');
  const groups = engagedSquads(world.map, engagement);
  if (!groups) return refuse('UNKNOWN_SQUAD');
  if (!world.loot) throw new Error('NO_SERVER_SECRET');
  const fighters = heroes.map((hero) => withInventoryLoadout(hero, world.inventory));
  const plan = deploySquads(groups, engagement, fighters, world.loot.seed, world.openBattlefield);
  const setup = {
    ...plan.deployment.setup,
    seed: battleRngSeed(world.loot.seed, plan.field.seed),
    taskHistory: world.knowledge?.history ?? {},
    tokenSecret: { seed: world.loot.seed, mapId: world.loot.sourceId },
  };
  const game = GameBoards.ofBoard(world.map);
  const result = startBattle(
    setup,
    { game, locationKey: world.location?.locationKey ?? 'cave' },
    rules,
  );
  result.battle.placement = plan.placement;
  applyBattleLoot(result.battle, groups, world.loot.dropContext, tierOf);
  world.battle = result.battle;
  engagement.startItems = startItemsOf(fighters);
  return done(result.events);
}

export function closeBattle(world: SquadWorld): Outcome {
  const { battle, engagement } = world;
  if (!engagement) return refuse('NO_ENGAGEMENT');
  if (!battle || !battle.outcome) return refuse('BATTLE_NOT_ENDED');
  const groups = engagedSquads(world.map, engagement);
  if (!groups) return refuse('UNKNOWN_SQUAD');
  const events: DomainEvent[] = [];
  const dropContext = battle.dropContext ?? world.loot?.dropContext;
  const victory = battle.outcome === 'victory';
  for (const { squad, tile } of groups) {
    if (victory) {
      removeToken('CROUPIER', world.map, tile);
      events.push({ type: 'SQUAD_DEFEATED', payload: { squadId: squad.id } });
    } else {
      changeTokenState(
        'CROUPIER',
        world.map,
        tile,
        { ...squad, creature: { ...squad.creature, attempts: (squad.creature.attempts ?? 0) + 1 } },
        'TOP',
        true,
      );
    }
  }
  const heroes = heroSummaries(battle, engagement);
  events.push({
    type: 'BATTLE_CLOSED',
    payload: {
      squadId: groups[0].squad.id,
      squadIds: groups.map(({ squad }) => squad.id),
      outcome: battle.outcome,
      heroAt: { ...engagement.heroAt },
      heroes,
      kills: victory ? enemiesIn(battle) : 0,
      ...(dropContext ? { dimension: dimensionOfTokenType(dropContext.tokenType) } : {}),
    },
  });
  world.battle = undefined;
  world.engagement = undefined;
  return done(events);
}
