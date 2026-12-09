import { Logger } from '@nestjs/common';
import {
  catalogueBoardSource,
  openBoard,
  serializeWorldDocument,
  staleWorldOf,
  type ServerWorld,
} from '@hexoflat/engine';
import { isSurfaceLocation } from '@hexoflat/engine/registry/location-key';
import { openDelveAt, type DelvesState } from '@hexoflat/engine/delves/delve-record';
import { ensureDelveEntryPuzzle } from '@hexoflat/engine/world/delve-entry-puzzle';
import { rebuildOutdatedDrawing } from '@hexoflat/engine/world/refresh-static-drawing';
import type { HeroSight } from '@hexoflat/engine/map/hero-fog';
import type { Presence } from '@hexoflat/engine/aggregates/progress-state';
import { GameBoards } from '@hexoflat/engine/world/game-boards';
import {
  expeditionSeed,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { loadAggregates, type Tx } from '../player/aggregate-store';

const logger = new Logger('WorldDocuments');

export async function heroSightOf(tx: Tx, heroId: string): Promise<HeroSight> {
  const { inventory } = await loadAggregates(tx, heroId, ['inventory']);
  if (!inventory) throw new Error(`Hero ${heroId} has no inventory aggregate`);
  return inventory.state;
}

export const worldDocumentKey = (mapId: string) => `srv-world:${mapId}`;

const gameStates = new WeakMap<Tx, GameBoards>();

export function gameBoardsOf(tx: Tx): GameBoards {
  const held = gameStates.get(tx);
  if (held) return held;
  const game = new GameBoards();
  gameStates.set(tx, game);
  return game;
}

function loaded(tx: Tx, world: ServerWorld): ServerWorld {
  gameBoardsOf(tx).load(world);
  return world;
}

export function isStaleWorldDocument(raw: string): boolean {
  return staleWorldOf(JSON.parse(raw)) !== null;
}

export async function saveWorldDocument(tx: Tx, expeditionId: string, world: ServerWorld) {
  gameBoardsOf(tx).load(world);
  await writeServerDocument(
    tx,
    expeditionId,
    worldDocumentKey(world.mapId),
    JSON.stringify(serializeWorldDocument(world)),
  );
}

export async function loadWorldDocument(
  tx: Tx,
  input: {
    expeditionId: string;
    heroId: string;
    mapId: string;
    now: number;
    presence: Presence | null;
    delves?: DelvesState;
  },
): Promise<ServerWorld | null> {
  const raw = await readServerDocument(tx, input.expeditionId, worldDocumentKey(input.mapId));
  if (!raw) return null;
  const parsed: unknown = JSON.parse(raw);
  const sight = await heroSightOf(tx, input.heroId);
  const stale = staleWorldOf(parsed);
  if (!stale) {
    const game = gameBoardsOf(tx);
    const world = openBoard(
      { kind: 'STORED', document: parsed, now: input.now },
      {
        heroId: input.heroId,
        sight,
        warn: (message) => logger.warn(message),
        game,
        presence: input.presence,
      },
    );
    const redrawn = rebuildOutdatedDrawing(world, input.heroId, sight, game);
    if (redrawn) {
      logger.warn(`World ${world.mapId} (${world.locationKey}) rebuilt from a newer drawing`);
      await saveWorldDocument(tx, input.expeditionId, redrawn);
      return loaded(tx, redrawn);
    }
    const record = openDelveAt(input.delves, world.mapId);
    if (record && ensureDelveEntryPuzzle(world, record)) {
      await saveWorldDocument(tx, input.expeditionId, world);
    }
    return loaded(tx, world);
  }
  if (!isSurfaceLocation(stale.locationKey)) {
    logger.warn(`Stale delve level ${stale.mapId} is lost`);
    return null;
  }
  logger.warn(
    `Stale world ${stale.mapId} (${stale.locationKey}, content version ${String(stale.found)}) replaced by a fresh map`,
  );
  const fresh = openBoard(
    catalogueBoardSource(
      stale.locationKey,
      stale.mapId,
      await expeditionSeed(tx, input.expeditionId),
    ),
    { heroId: input.heroId, sight, game: gameBoardsOf(tx), presence: input.presence },
  );
  await saveWorldDocument(tx, input.expeditionId, fresh);
  return loaded(tx, fresh);
}
