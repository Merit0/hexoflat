export { EHexActionType as EHexActionTypeForTests } from '@hexoflat/engine/enums/hex-action-type';
import type { ClientTokenView, ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { openBoard, type ServerWorld } from '@hexoflat/engine';
import { HEXOBJECT_KEYS, type THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { MAP_BOUND_WORLD_COMMANDS } from '@hexoflat/engine/aggregates/world-player-commands';
import { applyEffectsCommand } from '@hexoflat/engine/effects/apply-effects';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { ISerializedHexTile } from '@hexoflat/engine/map/models/hex-map-model';
import { boardFromJson, GameBoards } from '@hexoflat/engine/world/game-boards';
import { withTokensLaidOut } from '@hexoflat/engine/world/token-layout';
import { restoreStacks } from '@hexoflat/engine/world/restore-placement';
import { canEnter, HERO_ARRIVAL } from '@hexoflat/engine/world/cell-entry';
import { refuseMissingCell, restoreExplored } from '@hexoflat/engine/world/saved-board';
import { savedBoardOf } from '@hexoflat/engine/world/saved-board-test-setup';
import {
  productionGame,
  putTestToken,
  testGame,
} from '@hexoflat/engine/world/game-boards-test-setup';
import {
  boardCellsWithTokens,
  bottomTokenOn,
  concealedTokenOn,
  tokenIdOn,
} from '@hexoflat/engine/world/token-commands';
import { fixtureTokenId } from '@hexoflat/engine/world/token-ids-test-setup';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { presenceOn } from '@hexoflat/engine/world/board-arrival';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { moveHero } from '@hexoflat/engine/world/hero-presence';
import { teleportHero } from '@hexoflat/engine/world/hero-presence-test-setup';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { commandJournal, expeditionBlobs, heroAggregates, itemLedger } from '../db/schema';
import { loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
import { readDrawnChanges } from './drawn-token-documents';
import { readExploredKeys } from './exploration-documents';
import { readSavedStacks } from './placement-documents';
import { readStoredWorldHeader, saveWorldDocument } from './world-documents';
import * as worldDocuments from './world-documents';
import { vi } from 'vitest';

type Hex = { columnIndex: number; rowIndex: number };

function redrawnBoard(
  world: ServerWorld,
  at: Hex,
  geometry: Pick<ISerializedHexTile, 'cellType' | 'mapConnector'>,
): HexMapModel {
  const { stacks, explored } = savedBoardOf(world);
  const cells = world.map.cells.map((tile) =>
    coordinateKey(tile.coordinates) === coordinateKey(at) ? { ...tile, ...geometry } : tile,
  );
  const { map } = GameBoards.ofBoard(world.map).open(world.map.id, ({ tokens }) => ({
    map: boardFromJson({ cells }, world.map, tokens),
  }));
  restoreExplored(map, explored, refuseMissingCell);
  restoreStacks(map, stacks, refuseMissingCell);
  return map;
}

export function withLoadedTestCell(
  mapId: string,
  at: Hex,
  geometry: Pick<ISerializedHexTile, 'cellType' | 'mapConnector'>,
) {
  const load = worldDocuments.loadWorldDocument;
  return vi.spyOn(worldDocuments, 'loadWorldDocument').mockImplementation(async (tx, input) => {
    const world = await load(tx, input);
    if (!world || world.map.id !== mapId) return world;
    return { ...world, map: redrawnBoard(world, at, geometry) };
  });
}

export async function findStoredWorld(
  db: Db,
  expeditionId: string,
  mapId: string,
): Promise<ServerWorld | null> {
  return db.transaction(async (tx) => {
    const header = await readStoredWorldHeader(tx, expeditionId, mapId);
    if (!header) return null;
    const stacks = await readSavedStacks(tx, expeditionId, mapId);
    const explored = await readExploredKeys(tx, expeditionId, mapId);
    const drawnChanges = await readDrawnChanges(tx, expeditionId, mapId);
    const world = openBoard(
      { kind: 'STORED', document: header.document, stacks, explored, drawnChanges },
      { heroId: 'test-reader', sight: NO_GEAR, game: testGame() },
    );
    productionGame().load(world);
    return withTokensLaidOut(world, 'DRAWN');
  });
}

export async function readStoredWorld(db: Db, expeditionId: string, mapId: string) {
  const world = await findStoredWorld(db, expeditionId, mapId);
  if (!world) throw new Error(`Missing world document ${mapId}`);
  return world;
}

const MAP_BOUND: ReadonlySet<string> = new Set(MAP_BOUND_WORLD_COMMANDS);

export function onHeldMap(
  type: string,
  payload: Record<string, unknown>,
  progressState: unknown,
): Record<string, unknown> {
  if (!MAP_BOUND.has(type) || 'expectedMapId' in payload) return payload;
  const presence = (progressState as { presence?: { mapId: string } | null }).presence;
  return { ...payload, expectedMapId: presence?.mapId ?? 'no-map-held' };
}

type Relocator = {
  relocateFixture(userId: string, heroId: string, raw: unknown): Promise<unknown>;
};

export async function placeHeroIn(
  world: Relocator,
  userId: string,
  heroId: string,
  locationKey: string,
): Promise<void> {
  const previous = process.env.HEXOFLAT_E2E_FIXTURES;
  process.env.HEXOFLAT_E2E_FIXTURES = '1';
  try {
    await world.relocateFixture(userId, heroId, { locationKey });
  } finally {
    if (previous === undefined) delete process.env.HEXOFLAT_E2E_FIXTURES;
    else process.env.HEXOFLAT_E2E_FIXTURES = previous;
  }
}

export function standBesideObject(
  held: ServerWorld,
  key: THexobjectKey,
): { columnIndex: number; rowIndex: number } {
  const gate = held.map.cells.find((tile) => bottomTokenOn(held.map, tile)?.hexobjectKey === key)!;
  if (concealedTokenOn(held.map, gate))
    applyEffectsCommand(
      { map: held.map, heroes: {} },
      {
        type: 'APPLY_EFFECTS',
        payload: { effects: [{ effectId: 'reveal-object', target: gate.coordinates }] },
      },
    );
  const near = new Set(getHexNeighbors(gate.coordinates).map(coordinateKey));
  const stand = held.map.cells.find(
    (tile) =>
      near.has(coordinateKey(tile.coordinates)) &&
      tokenIdOn(held.map, tile) === null &&
      tile.cellType === 'ground',
  )!;
  exploreCells(held.map, gate.coordinates);
  teleportHero(held, stand.coordinates);
  return gate.coordinates;
}

export function revealedConnector(world: ServerWorld, side: 'N' | 'W') {
  const exit = world.map.cells.find((tile) => tile.mapConnector === side)!;
  const neighbors = new Set(getHexNeighbors(exit.coordinates).map(coordinateKey));
  const approach = world.map.cells.find(
    (tile) =>
      neighbors.has(coordinateKey(tile.coordinates)) &&
      !tile.mapConnector &&
      tile.cellType === 'ground',
  )!;
  exploreCells(world.map, exit.coordinates);
  return { exit, approach };
}

export async function storeHeroOn(
  db: Db,
  { heroId, expeditionId }: { heroId: string; expeditionId: string },
  held: ServerWorld,
  at?: Hex,
): Promise<void> {
  if (at) moveHero(held, { id: heroId, sight: NO_GEAR }, at);
  const presence = presenceOn(held);
  await db.transaction(async (tx) => {
    await saveWorldDocument(tx, expeditionId, held);
    const { progress } = await loadAggregatesForUpdate(tx, heroId, ['progress']);
    if (!progress) throw new Error(`Hero ${heroId} has no progress aggregate`);
    await saveAggregate(tx, heroId, 'progress', progress.revision, { ...progress.state, presence });
  });
}

interface StoredHero {
  heroId: string;
  expeditionId: string;
}

export async function storedGameplay(db: Db, { heroId, expeditionId }: StoredHero) {
  return {
    documents: await db
      .select()
      .from(expeditionBlobs)
      .where(eq(expeditionBlobs.expeditionId, expeditionId))
      .orderBy(expeditionBlobs.key),
    aggregates: await db
      .select()
      .from(heroAggregates)
      .where(eq(heroAggregates.heroId, heroId))
      .orderBy(heroAggregates.kind),
    ledger: await db
      .select()
      .from(itemLedger)
      .where(eq(itemLedger.heroId, heroId))
      .orderBy(itemLedger.id),
  };
}

export const journalOf = (db: Db, { heroId }: Pick<StoredHero, 'heroId'>) =>
  db
    .select()
    .from(commandJournal)
    .where(eq(commandJournal.heroId, heroId))
    .orderBy(commandJournal.id);

async function blockCells(
  db: Db,
  expeditionId: string,
  mapId: string,
  cellsOf: (board: ServerWorld) => ServerWorld['map']['cells'],
): Promise<void> {
  const held = await readStoredWorld(db, expeditionId, mapId);
  const tokens = boardCellsWithTokens(held.map);
  cellsOf(held)
    .filter((cell) => canEnter(cell, HERO_ARRIVAL, tokens))
    .forEach((cell) => {
      const id = fixtureTokenId('boulder', cell.coordinates);
      putTestToken(held.map, cell, HexObjectFactory.create(id, 'boulder'));
    });
  await db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));
}

export const blockAround = (db: Db, expeditionId: string, mapId: string, at: Hex) =>
  blockCells(db, expeditionId, mapId, ({ map }) =>
    getHexNeighbors(at).flatMap((near) => map.tileAt(near) ?? []),
  );

export const blockWholeBoard = (db: Db, expeditionId: string, mapId: string) =>
  blockCells(db, expeditionId, mapId, (board) => {
    board.returnHex = null;
    return board.map.cells;
  });

export const DESCENT = HEXOBJECT_KEYS.DELVE_DESCENT;

export function servedHeroCell(served: unknown): ClientTokenView['coordinates'] | null {
  const { tokens } = served as Pick<ClientWorldSnapshot, 'tokens'>;
  return tokens.find(({ kind }) => kind === 'hero')?.coordinates ?? null;
}
