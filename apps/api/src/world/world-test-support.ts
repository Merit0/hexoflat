export { EHexActionType as EHexActionTypeForTests } from '@hexoflat/engine/enums/hex-action-type';
export { serializeWorld, serializeWorldDocument } from '@hexoflat/engine';
import { openBoard, type ServerWorld } from '@hexoflat/engine';
import { deserializeWorld as readProjection } from '@hexoflat/engine/world/server-world';
import { HEXOBJECT_KEYS, type THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { MAP_BOUND_WORLD_COMMANDS } from '@hexoflat/engine/aggregates/world-player-commands';
import { applyEffectsCommand } from '@hexoflat/engine/effects/apply-effects';
import { boardFromJson, GameBoards } from '@hexoflat/engine/world/game-boards';
import type { ISerializedHexTile } from '@hexoflat/engine/map/models/hex-map-model';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { bottomTokenOn, concealedTokenOn, tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { teleportHero } from '@hexoflat/engine/world/hero-presence-test-setup';
import type { Db } from '../db/db.module';
import { loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
import { readStoredWorldHeader, saveWorldDocument } from './world-documents';
import * as worldDocuments from './world-documents';
import { vi } from 'vitest';

type Hex = { columnIndex: number; rowIndex: number };

export function withLoadedTestCell(
  mapId: string,
  at: Hex,
  geometry: Pick<ISerializedHexTile, 'cellType' | 'mapConnector'>,
) {
  const load = worldDocuments.loadWorldDocument;
  return vi.spyOn(worldDocuments, 'loadWorldDocument').mockImplementation(async (tx, input) => {
    const world = await load(tx, input);
    if (!world || world.map.id !== mapId) return world;
    const game = GameBoards.ofBoard(world.map);
    const source = world.map.toJSON();
    const map = boardFromJson(
      {
        ...source,
        tiles: source.tiles.map((tile) =>
          tile.coordinates && coordinateKey(tile.coordinates) === coordinateKey(at)
            ? { ...tile, ...geometry }
            : tile,
        ),
      },
      { id: world.map.id, mapId: world.map.mapId },
      game.tokens,
    );
    const loaded = { ...world, map };
    game.load(loaded);
    return loaded;
  });
}

export function deserializeWorld(raw: unknown): ServerWorld {
  if (!(raw as { format?: unknown }).format) return readProjection(raw, testGame());
  return openBoard(
    { kind: 'STORED', document: raw },
    { heroId: 'test-reader', sight: { equip: {} }, game: testGame() },
  );
}

export async function findStoredWorld(db: Db, expeditionId: string, mapId: string) {
  const raw = await readStoredWorldHeader(db, expeditionId, mapId);
  if (!raw) return null;
  return deserializeWorld(raw.document);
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
  gate.isRevealed = true;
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
  exit.isRevealed = true;
  return { exit, approach };
}

export async function storeHeroOn(
  db: Db,
  { heroId, expeditionId }: { heroId: string; expeditionId: string },
  held: ServerWorld,
  at?: Hex | null,
): Promise<void> {
  if (at !== undefined) teleportHero(held, at);
  const coordinates = held.heroCoordinates;
  const presence = coordinates
    ? { locationKey: held.locationKey, mapId: held.map.id, coordinates: { ...coordinates } }
    : null;
  await db.transaction(async (tx) => {
    await saveWorldDocument(tx, expeditionId, held);
    const { progress } = await loadAggregatesForUpdate(tx, heroId, ['progress']);
    if (!progress) throw new Error(`Hero ${heroId} has no progress aggregate`);
    await saveAggregate(tx, heroId, 'progress', progress.revision, { ...progress.state, presence });
  });
}

export const DESCENT = HEXOBJECT_KEYS.DELVE_DESCENT;
