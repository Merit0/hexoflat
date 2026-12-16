import { z } from 'zod';
import { boardFieldOf, type BoardField } from '../boards/board-field';
import { runBoardPipeline, type PipelineBoard } from '../boards/pipeline/run-board-pipeline';
import { assertDrawnTokenIds } from '../boards/drawn-token-ids';
import { BATTLEFIELD_CRYPT_MODEL } from '../content/boards/models/battlefield-crypt';
import { GameBoards } from '../world/game-boards';
import HexMapModel from '../map/models/hex-map-model';
import { HexTileModel } from '../map/models/hex-tile-model';
import { parseCoordinateKey } from '../boards/board-cell-map';
import { sha256Hex } from '../utils/hash/sha256';

export const BATTLEFIELD_BIOMES = { crypt: BATTLEFIELD_CRYPT_MODEL } as const;
export type BattlefieldBiome = keyof typeof BATTLEFIELD_BIOMES;
export const battlefieldBiomeSchema = z.enum(
  Object.keys(BATTLEFIELD_BIOMES) as [BattlefieldBiome, ...BattlefieldBiome[]],
);

export interface BattlefieldArea {
  columns: number;
  rows: number;
}

export function battlefieldVisibleArea(biome: BattlefieldBiome): BattlefieldArea {
  return BATTLEFIELD_BIOMES[biome].visibleArea;
}

export interface Battlefield {
  seed: string;
  biome: BattlefieldBiome;
  field: BoardField;
}

export interface BattleBoardSource {
  kind: 'BATTLE';
  biome: BattlefieldBiome;
  seed: string;
  boardId: string;
  field?: BoardField;
}

export type BattlefieldOpener = (source: BattleBoardSource) => Battlefield;

export function battlefieldSeed(squadId: string, attempt: number): string {
  return `${squadId}:battlefield:${attempt}`;
}

export function battleRngSeed(worldSeed: string, fieldSeed: string): string {
  return sha256Hex(JSON.stringify([worldSeed, fieldSeed]));
}

export function runBattlefieldPipeline(
  biome: BattlefieldBiome,
  seed: string,
  boardId: string,
  game: GameBoards,
): PipelineBoard {
  const pipeline = runBoardPipeline(BATTLEFIELD_BIOMES[biome], {
    boardId,
    seed,
    game,
  });
  assertDrawnTokenIds(pipeline.map, boardId);
  return pipeline;
}

export function newBattlefieldGame(): GameBoards {
  return new GameBoards();
}

export function battleMapOf(source: BattleBoardSource, game: GameBoards): HexMapModel {
  if (!source.field) throw new Error('BATTLE_FIELD_REQUIRED');
  const map = game.tokens.adopt(new HexMapModel());
  const { columns, rows } = BATTLEFIELD_BIOMES[source.biome].frame;
  map.name = source.boardId;
  map.width = columns;
  map.height = rows;
  map.fogPolicy = 'ALL_REVEALED';
  map.tokenIds = { boardId: source.boardId, next: 1 };
  map.tiles = Object.entries(source.field.cells).map(([key, terrain]) => {
    const tile = new HexTileModel();
    tile.coordinates = parseCoordinateKey(key);
    tile.terrain = terrain;
    tile.isRevealed = true;
    return tile;
  });
  return map;
}

export function battlefieldOf(
  pipeline: Pick<PipelineBoard, 'map'>,
  biome: BattlefieldBiome,
  seed: string,
): Battlefield {
  return { seed, biome, field: boardFieldOf(pipeline.map) };
}

export function generateBattlefield(
  biome: BattlefieldBiome,
  seed: string,
  boardId: string,
): Battlefield {
  return battlefieldOf(
    runBattlefieldPipeline(biome, seed, boardId, newBattlefieldGame()),
    biome,
    seed,
  );
}

export function openBattleMap(source: BattleBoardSource, game: GameBoards) {
  return game.open(source.boardId, (into) => {
    const { map, descriptor } = source.field
      ? { map: battleMapOf(source, into), descriptor: null }
      : runBattlefieldPipeline(source.biome, source.seed, source.boardId, into);
    return { map, mapId: source.boardId, descriptor };
  });
}
