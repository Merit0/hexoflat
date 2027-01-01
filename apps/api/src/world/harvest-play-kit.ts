import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll } from 'vitest';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import type { ServerWorld } from '@hexoflat/engine';
import type { TokenAction } from '@hexoflat/engine/enums/hex-action-type';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import type { THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import { holdTool } from '@hexoflat/engine/token-interaction/harvest-test-setup';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { outcomeOf } from '@hexoflat/engine/world/back-outcome';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import { teleportHero } from '@hexoflat/engine/world/hero-presence-test-setup';
import { tokenOnBoard } from '@hexoflat/engine/world/token-commands';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { ensureExpedition } from '../expedition/expedition-store';
import { loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { onHeldMap, placeHeroIn, readStoredWorld, storeHeroOn } from './world-test-support';
import { WorldService } from './world.service';

const MINT_LIMIT = 2000;

export const CELL = '4:4';
export const BESIDE = '3:4';
export const FIELD: Spot = { location: 'silesia', cell: CELL, beside: BESIDE };
export const TREE = '5:5';

export interface Player {
  userId: string;
  heroId: string;
  expeditionId: string;
  boardId: string;
  axe: string;
  pickaxe: string;
}
export interface Act {
  targetId: string;
  action: `${TokenAction}`;
  toolId?: string;
  commandId?: string;
  expectedRevision?: number;
}
export interface Spot {
  location: LocationKey;
  cell: string;
  beside: string;
}
export type Served = ClientWorldSnapshot['tokens'][number];

export function harvestPlay() {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  const stateOf = async ({ userId, heroId }: Player) =>
    (await kit.service.snapshot(userId, heroId)).aggregates;
  const willOf = async (player: Player) =>
    ((await stateOf(player)).progress!.state as { knowledge: { current: number } }).knowledge
      .current;
  const boardOf = ({ expeditionId, boardId }: Player) =>
    readStoredWorld(kit.db, expeditionId, boardId);

  async function giveTools(heroId: string) {
    return kit.db.transaction(async (tx) => {
      const { inventory } = await loadAggregatesForUpdate(tx, heroId, ['inventory']);
      const state: InventoryState = structuredClone(inventory!.state);
      const axe = holdTool(state, 'axe', 'weapon');
      const pickaxe = holdTool(state, 'pickaxe', 'shield');
      await saveAggregate(tx, heroId, 'inventory', inventory!.revision, state);
      return { axe, pickaxe };
    });
  }

  async function emptyHands(player: Player): Promise<void> {
    await kit.db.transaction(async (tx) => {
      const { inventory } = await loadAggregatesForUpdate(tx, player.heroId, ['inventory']);
      const state: InventoryState = structuredClone(inventory!.state);
      state.equip.weapon = null;
      state.equip.shield = null;
      await saveAggregate(tx, player.heroId, 'inventory', inventory!.revision, state);
    });
  }

  async function setWill(player: Player, will: number): Promise<void> {
    await kit.db.transaction(async (tx) => {
      const { progress } = await loadAggregatesForUpdate(tx, player.heroId, ['progress']);
      const state = structuredClone(progress!.state);
      state.knowledge.current = will;
      await saveAggregate(tx, player.heroId, 'progress', progress!.revision, state);
    });
  }

  function lay({ map }: ServerWorld, kind: THexobjectKey, count: number, cell: string): string[] {
    return Array.from({ length: count }, () => {
      const placed = croupierOf(map).placeNewToken(map, parseCoordinateKey(cell), (id) =>
        HexObjectFactory.create(id, kind),
      );
      if (placed.kind === 'REFUSED') throw new Error('REFUSED');
      return placed.token.id;
    });
  }

  async function heroBeside(
    at: string,
    play: (board: ServerWorld) => void,
    location: LocationKey = 'silesia',
  ): Promise<Player> {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, location);
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const { boardId } = (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;
    const tools = await giveTools(heroId);
    const board = await readStoredWorld(kit.db, expeditionId, boardId);
    teleportHero(board, parseCoordinateKey(at));
    play(board);
    if (location === 'silesia')
      exploreCells(board.map, parseCoordinateKey(TREE), parseCoordinateKey(CELL));
    await storeHeroOn(kit.db, { heroId, expeditionId }, board, parseCoordinateKey(at));
    return { userId, heroId, expeditionId, boardId, ...tools };
  }

  async function heroAtPile(kind: THexobjectKey, count: number, spot: Spot = FIELD) {
    let ids: string[] = [];
    const laid = (board: ServerWorld) => {
      ids = lay(board, kind, count, spot.cell);
    };
    const player = await heroBeside(spot.beside, laid, spot.location);
    return { player, ids, top: ids[count - 1] };
  }

  async function act(player: Player, { commandId = randomUUID(), ...sent }: Act) {
    const { heroId, userId } = player;
    const { revision, state } = (await stateOf(player)).progress!;
    const type = 'WORLD_INTERACT';
    const { targetId, action, toolId = `${heroId}:hand:weapon` } = sent;
    const payload = { toolId, targetId, action };
    return world.execute(userId, {
      commandId,
      heroId,
      aggregate: 'progress',
      expectedRevision: sent.expectedRevision ?? revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, state) } },
    });
  }
  const mine = (player: Player, targetId: string, more: Partial<Act> = {}) =>
    act(player, { targetId, action: 'MINE', toolId: player.pickaxe, ...more });
  const cut = (player: Player, targetId: string) =>
    act(player, { targetId, action: 'CUT', toolId: player.axe });

  async function served({ userId, heroId }: Player): Promise<Served[]> {
    const fresh = new WorldService(kit.db, kit.heroes);
    return ((await fresh.snapshot(userId, heroId)) as ClientWorldSnapshot).tokens;
  }
  const at = (tokens: readonly Served[], cell: string) =>
    tokens.filter(({ coordinates: c }) => `${c.columnIndex}:${c.rowIndex}` === cell);
  const touchedTokens = (response: unknown) =>
    (response as { touched: { world: ClientWorldSnapshot }[] }).touched[0].world.tokens;
  const harvestsIn = ({ events }: { events: { type: string }[] }) =>
    events.filter(({ type }) => type === 'RESOURCE_HARVESTED');

  async function amountOf(player: Player, key: string): Promise<number> {
    const { bag } = (await stateOf(player)).inventory!.state as InventoryState;
    return bag.reduce((sum, item) => sum + (item?.key === key ? item.amount : 0), 0);
  }

  async function tripToCamp({ userId, heroId }: Player): Promise<void> {
    await placeHeroIn(world, userId, heroId, 'camping');
    await placeHeroIn(world, userId, heroId, 'silesia');
  }

  async function heroAt(kind: THexobjectKey, count: number, wanted: string) {
    let ids: string[] = [];
    const player = await heroBeside(BESIDE, (board) => {
      const lower = count > 1 ? lay(board, kind, count - 1, CELL) : [];
      for (let turn = 0; turn < MINT_LIMIT; turn += 1) {
        const [top] = lay(board, kind, 1, CELL);
        const outcome = outcomeOf(tokenOnBoard(board.map, top)!, board.worldSeed);
        if (outcome?.type === 'TOKEN' && outcome.hexobjectKey === wanted) {
          ids = [...lower, top];
          return;
        }
        croupierOf(board.map).removeToken(board.map, top);
      }
      throw new Error(`no ${kind} shows ${wanted}`);
    });
    return { player, ids, top: ids[count - 1] };
  }

  async function backBeside(player: Player): Promise<void> {
    await tripToCamp(player);
    await storeHeroOn(kit.db, player, await boardOf(player), parseCoordinateKey(BESIDE));
  }

  async function takeQuest({ heroId }: Player, questId: string): Promise<void> {
    await kit.db.transaction(async (tx) => {
      const { progress } = await loadAggregatesForUpdate(tx, heroId, ['progress']);
      const state = structuredClone(progress!.state);
      state.quests.active = [{ questId, progress: 0, state: 'active' }];
      await saveAggregate(tx, heroId, 'progress', progress!.revision, state);
    });
  }
  const questOf = async (player: Player) =>
    ((await stateOf(player)).progress!.state as ProgressState).quests.active[0];

  return {
    kit: () => kit,
    world: () => world,
    stateOf,
    willOf,
    boardOf,
    giveTools,
    emptyHands,
    setWill,
    lay,
    heroBeside,
    heroAtPile,
    act,
    mine,
    cut,
    served,
    at,
    touchedTokens,
    harvestsIn,
    amountOf,
    tripToCamp,
    heroAt,
    backBeside,
    takeQuest,
    questOf,
  };
}
