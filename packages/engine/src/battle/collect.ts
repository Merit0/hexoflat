import type { DomainEvent } from '../commands/types';
import type { IInventoryDraft } from '../inventory/apply-stock';
import { pickupStack } from '../loot';
import { openInSpace } from '../containers';
import { carriesUniqueDrops } from '../containers/unique-drops';
import { lootTableOf } from '../content/loot-tables.content';
import { fallenEnemies } from './grave-carriers';
import { BATTLE_CREATURES, lootTableIdOfKind } from './battle-catalogue';
import { createGraveContainer } from './grave-contents';
import { collectActorRefusal, graveAt, graveSpace } from './grave-container-space';
import { isFreeHex } from './battle-board';
import type { BattleAction } from './battle-commands';
import type { BattleCreature, BattleState, CollectState, Grave } from './battle-state';
import { isAdjacentHex, sameHex } from './hex-battle-geom';
import { moveParticipant, positionOf, attachGraveContainer } from './participants';
import { reject, type BattleRejection } from './battle-rejection';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';

export { graveAt };

export interface CollectContext {
  game?: import('../world/game-boards').GameBoards;
  prepareHands?: (
    actor: BattleCreature,
    hands: BattleCreature['hands'],
  ) => BattleCreature['hands'] | null;
  inventory?: IInventoryDraft;
}

export const COLLECT_ACTION_KINDS: ReadonlySet<BattleAction['kind']> = new Set([
  'move',
  'loot-grave',
  'pickup-loot',
]);

export function inCollectPhase(state: BattleState): boolean {
  return state.phase === 'ended' && state.outcome === 'victory' && !!state.collect;
}

export function lootLeft(collect: CollectState): boolean {
  return collect.items.length > 0 || collect.graves.some((grave) => !grave.examined);
}

export function enterCollectPhase(state: BattleState): DomainEvent[] {
  const graves: Grave[] = [];
  for (const creature of fallenEnemies(state)) {
    const table = lootTableIdOfKind(creature.kind);
    const grave: Grave = {
      id: creature.id,
      hex: { ...positionOf(state, creature) },
      tables: table ? [table] : [],
      dimensions: table ? [BATTLE_CREATURES[creature.kind].dimension] : [],
      examined: false,
      ...(creature.trophyBonus ? { trophyBonuses: [creature.trophyBonus] } : {}),
    };
    const withContents = { ...grave, container: createGraveContainer(state, grave) };
    attachGraveContainer(state, withContents);
    graves.push(withContents);
    if (table && carriesUniqueDrops(lootTableOf(table))) delete state.uniqueDropOverride;
  }
  state.collect = { graves, items: [] };
  return [
    {
      type: 'GRAVES_MARKED',
      payload: { battleId: state.id, hexes: graves.map((grave) => ({ ...grave.hex })) },
    },
  ];
}

function noInventory(): IInventoryDraft {
  return { current: undefined, events: [] };
}

export function lootGrave(
  state: BattleState,
  actor: BattleCreature,
  hex: IHexCoordinates,
  ctx: CollectContext,
): DomainEvent[] | BattleRejection {
  const opened = openInSpace(graveSpace(), state, actor.id, hex, ctx.inventory ?? noInventory());
  return opened.ok ? opened.events : reject(opened.reason!);
}

export function pickupLoot(
  state: BattleState,
  actor: BattleCreature,
  hex: IHexCoordinates,
  ctx: CollectContext,
): DomainEvent[] | BattleRejection {
  const collect = state.collect!;
  const picked = pickupStack({
    stacks: collect.items,
    isTarget: (item) => sameHex(item.hex, hex),
    adjacent: isAdjacentHex(positionOf(state, actor), hex),
    bag: ctx.inventory ?? noInventory(),
  });
  if (!picked.ok) return reject(picked.reason);
  const item = picked.stack;
  collect.items = picked.remaining;
  return [
    {
      type: 'LOOT_PICKED',
      payload: {
        creatureId: actor.id,
        hex: { ...item.hex },
        itemKey: item.itemKey,
        amount: item.amount,
      },
    },
  ];
}

export function collectStep(
  state: BattleState,
  mover: BattleCreature,
  hex: IHexCoordinates,
): DomainEvent[] | BattleRejection {
  if (!isAdjacentHex(positionOf(state, mover), hex)) return reject('NOT_ADJACENT');
  if (!isFreeHex(state, hex)) return reject('HEX_BLOCKED');
  const from = moveParticipant(state, mover, hex);
  return [
    {
      type: 'CREATURE_MOVED',
      payload: { creatureId: mover.id, from, to: { ...hex }, cost: 0, willLeft: 0 },
    },
  ];
}

export function collectRefusal(
  state: BattleState,
  actor: BattleCreature,
  action: BattleAction,
): BattleRejection | null {
  if (!COLLECT_ACTION_KINDS.has(action.kind)) return reject('BATTLE_ENDED');
  const refused = collectActorRefusal(state, actor);
  return refused ? reject(refused) : null;
}
