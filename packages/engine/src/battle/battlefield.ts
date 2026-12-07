import { z } from 'zod';
import { battlefieldCenter } from '../boards/pipeline/pieces/battlefield';
import { runBoardPipeline, type PipelineBoard } from '../boards/pipeline/run-board-pipeline';
import { BATTLEFIELD_CRYPT_MODEL } from '../content/boards/models/battlefield-crypt';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import type { BattleTerrain, Boulder } from './battle-state';
import { placeInBattleFrame } from './hex-battle-geom';

export const BATTLEFIELD_BIOMES = { crypt: BATTLEFIELD_CRYPT_MODEL } as const;
export type BattlefieldBiome = keyof typeof BATTLEFIELD_BIOMES;
export const battlefieldBiomeSchema = z.enum(
  Object.keys(BATTLEFIELD_BIOMES) as [BattlefieldBiome, ...BattlefieldBiome[]],
);

export interface Battlefield {
  seed: string;
  biome: BattlefieldBiome;
  board: Record<string, BattleTerrain>;
  boulders: Boulder[];
}

const BATTLE_TERRAIN_OF: Partial<Record<string, BattleTerrain>> = {
  rubble: 'rubble',
  ledge: 'ledge',
  oil: 'oil',
  saw: 'saw',
};

export function battlefieldSeed(squadId: string, attempt: number): string {
  return `${squadId}:battlefield:${attempt}`;
}

function frameOf(model: BoardRecipeInput) {
  return { frame: model.frame };
}

export function battlefieldFromPipeline(
  pipeline: PipelineBoard,
  biome: BattlefieldBiome,
  seed: string,
): Battlefield {
  const centre = battlefieldCenter(frameOf(BATTLEFIELD_BIOMES[biome]));
  const board: Record<string, BattleTerrain> = {};
  const boulders: Boulder[] = [];
  for (const tile of pipeline.map.tiles) {
    const hex = placeInBattleFrame(centre, tile.coordinates);
    const objectKey = tile.hexobject?.hexobjectKey;
    if (objectKey === HEXOBJECT_KEYS.STONE_WALL) {
      board[coordinateKey(hex)] = 'wall';
      continue;
    }
    board[coordinateKey(hex)] = BATTLE_TERRAIN_OF[tile.terrain] ?? 'floor';
    if (objectKey === HEXOBJECT_KEYS.ROCK)
      boulders.push({ id: `boulder-${boulders.length + 1}`, pos: hex });
  }
  return { seed, biome, board, boulders };
}

export function generateBattlefield(biome: BattlefieldBiome, seed: string): Battlefield {
  const pipeline = runBoardPipeline(BATTLEFIELD_BIOMES[biome], { seed });
  return battlefieldFromPipeline(pipeline, biome, seed);
}
