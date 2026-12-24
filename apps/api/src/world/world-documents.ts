import { Logger } from '@nestjs/common';
import {
  catalogueBoardSource,
  openBoard,
  serializeWorldDocument,
  staleWorldOf,
  type ServerWorld,
} from '@hexoflat/engine';
import { isSurfaceLocation } from '@hexoflat/engine/registry/location-key';
import type { HeroSight } from '@hexoflat/engine/world/hero-sight';
import { ENABLED_TOKEN_KINDS } from '@hexoflat/engine/world/enabled-token-kinds';
import type { Presence } from '@hexoflat/engine/aggregates/progress-state';
import { requireArrival } from '@hexoflat/engine/world/board-arrival';
import { arrivalCellAt } from '@hexoflat/engine/world/cell-entry';
import { tokenLayoutOf } from '@hexoflat/engine/world/token-layout';
import { boardCellsWithTokens } from '@hexoflat/engine/world/token-commands';
import { GameBoards } from '@hexoflat/engine/world/game-boards';
import { requireWorldDocumentFormat } from '@hexoflat/engine/world/static-board-document';
import { BOARD_WORLD_FORMAT } from '@hexoflat/engine/world/world-document-format';
import {
  parseSaveDocument,
  SaveDocumentInvalidError,
} from '@hexoflat/engine/world/save-document-error';
import {
  deleteServerDocuments,
  expeditionSeed,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { deleteExploredKeys, readExploredKeys, writeExploredKeys } from './exploration-documents';
import {
  deleteSavedStacks,
  readSavedStacks,
  readTokenSerial,
  writeSavedStacks,
  writeTokenSerial,
} from './placement-documents';
import { loadAggregates, type Executor, type Tx } from '../player/aggregate-store';
import { ownerMapOf, readWorldIndex } from './world-index';

const logger = new Logger('WorldDocuments');

export async function heroSightOf(tx: Tx, heroId: string): Promise<HeroSight> {
  const { inventory } = await loadAggregates(tx, heroId, ['inventory']);
  if (!inventory) throw new Error(`Hero ${heroId} has no inventory aggregate`);
  return inventory.state;
}

export const worldDocumentKey = (mapId: string) => `srv-world:${mapId}`;

export async function readStoredWorldHeader(exec: Executor, expeditionId: string, mapId: string) {
  const raw = await readServerDocument(exec, expeditionId, worldDocumentKey(mapId));
  if (raw === null) return null;
  const document = parseSaveDocument(raw, 'srv-world');
  const format = requireWorldDocumentFormat(document);
  if (document.mapId !== mapId) throw new SaveDocumentInvalidError(format);
  const owner = ownerMapOf(await readWorldIndex(exec, expeditionId), mapId);
  if (owner !== null && document.locationKey !== owner)
    throw new SaveDocumentInvalidError(
      format,
      new Error(`board ${mapId} belongs to map ${owner}, not ${String(document.locationKey)}`),
    );
  if (format === BOARD_WORLD_FORMAT && !Number.isInteger(document.contentVersion))
    throw new SaveDocumentInvalidError(format);

  return { document, stale: staleWorldOf(document) };
}

export async function deleteWorldDocuments(
  tx: Tx,
  expeditionId: string,
  mapIds: readonly string[],
): Promise<void> {
  if (!mapIds.length) return;
  await deleteSavedStacks(tx, expeditionId, mapIds);
  await deleteExploredKeys(tx, expeditionId, mapIds);
  await deleteServerDocuments(tx, expeditionId, mapIds.map(worldDocumentKey));
}

const gameStates = new WeakMap<Tx, GameBoards>();
const loadedCounters = new WeakMap<Tx, Promise<number>>();
export function gameBoardsOf(tx: Tx): GameBoards {
  const held = gameStates.get(tx);
  if (held) return held;
  const game = new GameBoards(ENABLED_TOKEN_KINDS);
  gameStates.set(tx, game);
  return game;
}

export async function expeditionGame(tx: Tx, expeditionId: string): Promise<GameBoards> {
  const game = gameBoardsOf(tx);
  const counter = loadedCounters.get(tx) ?? readTokenSerial(tx, expeditionId);
  loadedCounters.set(tx, counter);
  game.croupier.restoreTokenSerial(await counter);
  return game;
}

export async function saveWorldDocument(tx: Tx, expeditionId: string, world: ServerWorld) {
  const source = GameBoards.ofBoard(world.map);
  const game = await expeditionGame(tx, expeditionId);
  game.croupier.restoreTokenSerial(source.croupier.nextTokenSerial);
  game.load(world);
  await writeSavedStacks(tx, expeditionId, world);
  await writeExploredKeys(tx, expeditionId, world);
  const nextTokenSerial = game.croupier.nextTokenSerial;
  if (nextTokenSerial > (await loadedCounters.get(tx)!)) {
    await writeTokenSerial(tx, expeditionId, nextTokenSerial);
    loadedCounters.set(tx, Promise.resolve(nextTokenSerial));
  }
  await writeServerDocument(
    tx,
    expeditionId,
    worldDocumentKey(world.map.id),
    JSON.stringify(serializeWorldDocument(world)),
  );
}

function layTokens(world: ServerWorld): void {
  const { map } = world;
  const { croupier } = GameBoards.ofBoard(map);
  for (const { at, token } of tokenLayoutOf(world)) {
    const placement = croupier.restoreToken(map, at, token);
    if ('code' in placement && placement.code === 'TOKEN_CELL_TAKEN')
      throw new SaveDocumentInvalidError(
        worldDocumentKey(map.id),
        new Error(`drawn token ${token.id} finds its cell taken`),
      );
  }
}

export function withTokensLaidOut(world: ServerWorld): ServerWorld {
  layTokens(world);
  const { map, returnHex } = world;
  if (returnHex)
    world.returnHex = requireArrival(
      arrivalCellAt(boardCellsWithTokens(map), returnHex),
      'BOARD_ENTRY',
      world,
    );
  return world;
}

export async function loadWorldDocument(
  tx: Tx,
  input: {
    expeditionId: string;
    heroId: string;
    mapId: string;
    presence: Presence | null;
  },
): Promise<ServerWorld | null> {
  const loaded = await readStoredWorldHeader(tx, input.expeditionId, input.mapId);
  if (!loaded) return null;
  const { document, stale } = loaded;
  const sight = await heroSightOf(tx, input.heroId);
  if (!stale) {
    const game = await expeditionGame(tx, input.expeditionId);
    const stacks = await readSavedStacks(tx, input.expeditionId, input.mapId);
    const explored = await readExploredKeys(tx, input.expeditionId, input.mapId);
    return withTokensLaidOut(
      openBoard(
        { kind: 'STORED', document, stacks, explored },
        {
          heroId: input.heroId,
          sight,
          warn: (message) => logger.warn(message),
          game,
          presence: input.presence,
        },
      ),
    );
  }
  if (!isSurfaceLocation(stale.locationKey)) {
    logger.warn(`Stale delve level ${stale.mapId} is lost`);
    return null;
  }
  logger.warn(
    `Stale world ${stale.mapId} (${stale.locationKey}, content version ${String(stale.found)}) replaced by a fresh map`,
  );
  const fresh = withTokensLaidOut(
    openBoard(
      catalogueBoardSource(
        stale.locationKey,
        stale.mapId,
        await expeditionSeed(tx, input.expeditionId),
      ),
      {
        heroId: input.heroId,
        sight,
        game: await expeditionGame(tx, input.expeditionId),
        presence: input.presence,
      },
    ),
  );
  await saveWorldDocument(tx, input.expeditionId, fresh);
  return fresh;
}
