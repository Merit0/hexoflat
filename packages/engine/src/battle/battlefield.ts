import { z } from 'zod';
import { boardFieldOf, type BoardField } from '../boards/board-field';
import { runBoardPipeline, type PipelineBoard } from '../boards/pipeline/run-board-pipeline';
import { assertDrawnTokenIds } from '../boards/token-ids';
import { BATTLEFIELD_CRYPT_MODEL } from '../content/boards/models/battlefield-crypt';
import { GameBoards } from '../world/game-boards';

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
}

export type BattlefieldOpener = (source: BattleBoardSource) => Battlefield;

export function battlefieldSeed(squadId: string, attempt: number): string {
  return `${squadId}:battlefield:${attempt}`;
}

export function runBattlefieldPipeline(
  biome: BattlefieldBiome,
  seed: string,
  boardId: string,
): PipelineBoard {
  const pipeline = runBoardPipeline(BATTLEFIELD_BIOMES[biome], {
    boardId,
    seed,
    game: new GameBoards(),
  });
  assertDrawnTokenIds(pipeline.map, boardId);
  return pipeline;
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
  return battlefieldOf(runBattlefieldPipeline(biome, seed, boardId), biome, seed);
}
