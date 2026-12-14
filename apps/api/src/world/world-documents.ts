import { Logger } from '@nestjs/common';
import {
  catalogueBoardSource,
  openBoard,
  serializeWorldDocument,
  staleWorldOf,
  type ServerWorld,
} from '@hexoflat/engine';
import { isSurfaceLocation } from '@hexoflat/engine/registry/location-key';
import { BoardDocumentError } from '@hexoflat/engine/boards/board-document';
import { openDelveAt, type DelvesState } from '@hexoflat/engine/delves/delve-record';
import { ensureDelveEntryPuzzle } from '@hexoflat/engine/world/delve-entry-puzzle';
import { rebuildOutdatedDrawing } from '@hexoflat/engine/world/refresh-static-drawing';
import type { HeroSight } from '@hexoflat/engine/map/hero-fog';
import type { Presence } from '@hexoflat/engine/aggregates/progress-state';
import { GameBoards } from '@hexoflat/engine/world/game-boards';
import {
  BATTLE_DOCUMENT_FORMAT,
  battleDocumentOf,
  battleOfDocument,
  restoreBattleDocument,
} from '@hexoflat/engine/battle/battle-document';
import { requireWorldDocumentFormat } from '@hexoflat/engine/world/static-board-document';
import { BOARD_WORLD_FORMAT, documentFormatOf } from '@hexoflat/engine/world/world-document-format';
import {
  parseSaveDocument,
  SaveDocumentInvalidError,
  SaveFormatUnsupportedError,
} from '@hexoflat/engine/world/save-document-error';
import {
  deleteServerDocuments,
  expeditionSeed,
  readServerDocument,
  SERVER_KEY_PATTERN,
  writeServerDocument,
} from '../expedition/expedition-store';
import { loadAggregates, type Executor, type Tx } from '../player/aggregate-store';
import { isSeekerBoardId } from '@hexoflat/engine/world/board-owner';

const logger = new Logger('WorldDocuments');

export async function heroSightOf(tx: Tx, heroId: string): Promise<HeroSight> {
  const { inventory } = await loadAggregates(tx, heroId, ['inventory']);
  if (!inventory) throw new Error(`Hero ${heroId} has no inventory aggregate`);
  return inventory.state;
}

export const worldDocumentKey = (mapId: string) => `srv-world:${mapId}`;

function battleReference(battle: unknown): string | null {
  if (!battle || typeof battle !== 'object') return null;
  const { boardId: id } = battle as { boardId?: unknown };
  return typeof id === 'string' && id.startsWith('battle:') && SERVER_KEY_PATTERN.test(id)
    ? id
    : null;
}

export async function readStoredWorldHeader(exec: Executor, expeditionId: string, mapId: string) {
  if (isSeekerBoardId(mapId)) return null;
  const raw = await readServerDocument(exec, expeditionId, worldDocumentKey(mapId));
  if (raw === null) return null;
  const document = parseSaveDocument(raw, 'srv-world');
  const format = requireWorldDocumentFormat(document);
  if (document.mapId !== mapId) throw new SaveDocumentInvalidError(format);
  if (format === BOARD_WORLD_FORMAT && !Number.isInteger(document.contentVersion))
    throw new SaveDocumentInvalidError(format);

  const { battle } = document;
  const battleId = battleReference(battle);
  if (battle != null) {
    if (typeof battle === 'object' && ('id' in battle || 'field' in battle || 'board' in battle))
      throw new SaveFormatUnsupportedError('embedded battle');
    if (!battleId || Object.keys(battle).length !== 1)
      throw new SaveDocumentInvalidError('battle reference');
  }
  return { document, battleId, stale: staleWorldOf(document) };
}

export async function readWorldDocuments(exec: Executor, expeditionId: string, mapId: string) {
  const header = await readStoredWorldHeader(exec, expeditionId, mapId);
  if (!header) return null;
  const { document, battleId, stale } = header;
  if (!battleId) return { document, savedBattle: null, stale };

  const stored = await readServerDocument(exec, expeditionId, battleId);
  if (stored === null) throw new SaveDocumentInvalidError('missing battle document');
  const value = parseSaveDocument(stored, BATTLE_DOCUMENT_FORMAT);
  const format = documentFormatOf(value);
  if (format !== BATTLE_DOCUMENT_FORMAT) throw new SaveFormatUnsupportedError(format);
  const savedBattle = battleOfDocument(value, battleId, mapId);
  if (!savedBattle) throw new SaveDocumentInvalidError(BATTLE_DOCUMENT_FORMAT);
  return { document: { ...document, battle: null }, savedBattle, stale };
}

export async function readWorldDocumentData(
  exec: Executor,
  expeditionId: string,
  mapId: string,
): Promise<Record<string, unknown> | null> {
  const loaded = await readWorldDocuments(exec, expeditionId, mapId);
  if (!loaded) return null;
  return { ...loaded.document, battle: loaded.savedBattle?.battle ?? null };
}

async function savedBattleId(tx: Tx, expeditionId: string, mapId: string) {
  const raw = await readServerDocument(tx, expeditionId, worldDocumentKey(mapId));
  return raw === null ? null : battleReference(parseSaveDocument(raw, 'srv-world').battle);
}

export async function deleteWorldDocuments(
  tx: Tx,
  expeditionId: string,
  mapIds: readonly string[],
): Promise<void> {
  const keys: string[] = [];
  for (const mapId of mapIds) {
    const battleId = await savedBattleId(tx, expeditionId, mapId);
    keys.push(worldDocumentKey(mapId));
    if (battleId) keys.push(battleId);
  }
  await deleteServerDocuments(tx, expeditionId, keys);
}

const gameStates = new WeakMap<Tx, GameBoards>();

export function gameBoardsOf(tx: Tx): GameBoards {
  const held = gameStates.get(tx);
  if (held) return held;
  const game = new GameBoards();
  gameStates.set(tx, game);
  return game;
}

export async function saveWorldDocument(tx: Tx, expeditionId: string, world: ServerWorld) {
  gameBoardsOf(tx).load(world);
  const previous = await savedBattleId(tx, expeditionId, world.mapId);
  const boardId = world.battle?.boardId ?? null;
  if (boardId && world.battle) {
    await writeServerDocument(
      tx,
      expeditionId,
      boardId,
      JSON.stringify(battleDocumentOf(world.battle, world.mapId)),
    );
  }
  await writeServerDocument(
    tx,
    expeditionId,
    worldDocumentKey(world.mapId),
    JSON.stringify({ ...serializeWorldDocument(world), battle: boardId ? { boardId } : null }),
  );
  if (previous && previous !== boardId) await deleteServerDocuments(tx, expeditionId, [previous]);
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
  const loaded = await readWorldDocuments(tx, input.expeditionId, input.mapId);
  if (!loaded) return null;
  const { document: parsed, savedBattle, stale } = loaded;
  const sight = await heroSightOf(tx, input.heroId);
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
    if (savedBattle) {
      world.battle = savedBattle.battle;
      try {
        restoreBattleDocument(world.battle, savedBattle.document, {
          game,
          locationKey: world.locationKey,
        });
      } catch (error) {
        if (error instanceof BoardDocumentError)
          throw new SaveDocumentInvalidError(BATTLE_DOCUMENT_FORMAT, error);
        throw error;
      }
    }
    const redrawn = rebuildOutdatedDrawing(world, input.heroId, sight, game);
    if (redrawn) {
      logger.warn(`World ${world.mapId} (${world.locationKey}) rebuilt from a newer drawing`);
      await saveWorldDocument(tx, input.expeditionId, redrawn);
      return redrawn;
    }
    const record = openDelveAt(input.delves, world.mapId);
    if (record && ensureDelveEntryPuzzle(world, record)) {
      await saveWorldDocument(tx, input.expeditionId, world);
    }
    return world;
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
  return fresh;
}
