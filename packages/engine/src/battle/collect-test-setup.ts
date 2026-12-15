import { setParticipantContainer } from './participants';
import { reloadedBattle } from './battle-entry-test-setup';
import { locationDropContext } from '../registry/location-drop-context';
import { DEFAULT_DROP_CONTEXT } from '../tokens/drop-context';
import { expect } from 'vitest';
import { createContainer } from '../containers';
import { lootTableOf } from '../content/loot-tables.content';
import type { DomainEvent } from '../commands/types';
import type { IInventoryDraft } from '../inventory/apply-stock';
import { emptyInventoryState, type InventoryState } from '../inventory/inventory-state';
import { applyBattleCommand } from './apply-battle';
import { enemyCreature } from './battle-catalogue';
import { damageAndCheckBattleEnd } from './battle-end';
import { BATTLE_RULES } from './battle-content';
import { creatureById } from './battle-board';
import type { BattleAction } from './battle-commands';
import type { BattleCreatureView, BattleState, BattleTokenSecret } from './battle-state';
import { type BattleHexLook } from './battle-field';
import { battleFieldFromLooks } from './battle-layout-test-setup';
import { hexagonBoard, hero, TEST_TOKEN_SECRET } from './battle-test-setup';
import { graveLootSource, graveTokenSource } from './grave-token-source';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { battleStableKey } from './hex-battle-geom';
import { offsetToAxial } from '../utils/hex-utils';
import { battleBoardMapId } from './battle-field';
import { hpOf, positionOf } from './participants';
import { testBattleStart } from './battle-entry-test-setup';

export const ON = { ...BATTLE_RULES, graveLootEnabled: true };
export const ORIGIN = { columnIndex: 9, rowIndex: 8 };
export const TARGET = { columnIndex: 10, rowIndex: 8 };

export const RING_OF_TARGET: Record<string, BattleHexLook> = {
  '11:8': 'wall',
  '10:7': 'wall',
  '9:7': 'wall',
  '9:9': 'wall',
  '10:9': 'wall',
};

export function warrior(id: string, pos: IHexCoordinates): BattleCreatureView {
  return enemyCreature('skeleton-warrior', id, pos);
}

export function king(id: string, pos: IHexCoordinates): BattleCreatureView {
  return enemyCreature('skeleton-king', id, pos);
}

export function fight(
  enemies: BattleCreatureView[],
  options: {
    seed?: string;
    id?: string;
    board?: Record<string, BattleHexLook>;
    heroAt?: IHexCoordinates;
    tokenSecret?: BattleTokenSecret;
  } = {},
): BattleState {
  const id = options.id ?? 'b1';
  const battle = testBattleStart(
    {
      id,
      seed: options.seed ?? 'loot-seed',
      field: battleFieldFromLooks(battleBoardMapId(id), options.board ?? hexagonBoard()),
      creatures: [hero(options.heroAt ?? ORIGIN), ...enemies],
      tokenSecret: options.tokenSecret ?? TEST_TOKEN_SECRET,
    },
    ON,
  ).battle;
  battle.dropContext = locationDropContext('cave');
  return battle;
}

export function slay(state: BattleState, ...ids: string[]): void {
  for (const id of ids) {
    const creature = creatureById(state, id)!;
    damageAndCheckBattleEnd(state, creature, hpOf(creature));
  }
}

export function won(
  enemies: BattleCreatureView[],
  options: Parameters<typeof fight>[1] = {},
): BattleState {
  const state = fight(enemies, options);
  slay(state, ...enemies.map((enemy) => enemy.id));
  return state;
}

export interface Played {
  battle: BattleState;
  events: DomainEvent[];
  inventory: InventoryState | undefined;
  refused: string | null;
}

export function play(
  state: BattleState,
  action: BattleAction,
  inventory = emptyInventoryState('hero'),
): Played {
  const draft: IInventoryDraft = { current: inventory, events: [] };
  const result = applyBattleCommand(
    reloadedBattle(state),
    { type: 'BATTLE', payload: { kind: 'hero', heroId: 'hero', atMs: 0, action } },
    ON,
    { inventory: draft },
  );
  const refusal = result.events.find((event) => event.type === 'BATTLE_REJECTED');
  return {
    battle: refusal ? state : result.battle!,
    events: [...result.events, ...draft.events],
    inventory: draft.current,
    refused: refusal ? String((refusal.payload as { rejected: string }).rejected) : null,
  };
}

export const lootAt = (hex: IHexCoordinates): BattleAction => ({ kind: 'loot-grave', hex });
export const pickAt = (hex: IHexCoordinates): BattleAction => ({ kind: 'pickup-loot', hex });
export const stepTo = (hex: IHexCoordinates): BattleAction => ({ kind: 'move', hex });

export function expectRefused(
  state: BattleState,
  action: BattleAction,
  code: string,
  inventory = emptyInventoryState('hero'),
): void {
  const before = JSON.stringify(state);
  const bag = JSON.stringify(inventory);
  const result = play(state, action, inventory);
  expect(result.refused).toBe(code);
  expect(JSON.stringify(result.battle)).toBe(before);
  expect(JSON.stringify(result.inventory)).toBe(bag);
  expect(result.events.filter((event) => event.type.startsWith('ITEM_'))).toEqual([]);
  expect(positionOf(result.battle, creatureById(result.battle, 'hero')!)).toEqual(
    positionOf(state, creatureById(state, 'hero')!),
  );
}

export function setGraveTables(state: BattleState, index: number, tables: string[]): void {
  const grave = state.collect!.graves[index];
  grave.tables = tables;
  setParticipantContainer(
    state,
    grave.id,
    createContainer({
      id: battleStableKey(grave.hex),
      kind: 'grave',
      at: offsetToAxial(grave.hex),
      tables: tables.map((id) => lootTableOf(id)),
      ...graveLootSource(state, battleStableKey(grave.hex)),
      dropContext: state.dropContext ?? DEFAULT_DROP_CONTEXT,
      tokenSource: graveTokenSource(state),
    }),
  );
}
