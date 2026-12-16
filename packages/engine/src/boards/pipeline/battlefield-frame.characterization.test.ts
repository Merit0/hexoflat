import { describe, expect, it } from 'vitest';
import { BATTLEFIELD_CRYPT_MODEL } from '../../content/boards/models/battlefield-crypt';
import type { BoardRecipeInput } from '../../content/boards/recipe-schema';
import type { IHexCoordinates } from '../../map/interfaces/hex-tile-config-interface';
import { sha256Hex } from '../../utils/hash/sha256';
import { axialToOffset, offsetToAxial } from '../../utils/hex-utils';
import { runBoardPipeline } from './run-board-pipeline';
import { testGame } from '../../world/game-boards-test-setup';

const SEEDS = 100;
const FRAME_CENTRE = offsetToAxial({ columnIndex: 9, rowIndex: 8 });
const OLD_CENTRE = offsetToAxial({ columnIndex: 6, rowIndex: 5 });
const OLD_FRAME = { width: 13, height: 11 };

const COVERED = {
  ...BATTLEFIELD_CRYPT_MODEL,
  id: 'battlefield-covered',
  stages: {
    ...BATTLEFIELD_CRYPT_MODEL.stages,
    objects: [{ kind: 'battle-cover', cover: [2, 4], objects: ['stone-wall', 'rock'] }],
    checks: [{ ...BATTLEFIELD_CRYPT_MODEL.stages.checks[0], cover: [2, 4] }],
  },
} satisfies BoardRecipeInput;

type Tile = Record<string, unknown> & { coordinates: IHexCoordinates };
type Placement = { hexobject?: { hexobjectKey: string }; coordinates: IHexCoordinates[] };
type HexObject = { hexobjectKey: string; id: string };

function inOldFrame(hex: IHexCoordinates): IHexCoordinates {
  const a = offsetToAxial(hex);
  return axialToOffset({
    q: a.q - FRAME_CENTRE.q + OLD_CENTRE.q,
    r: a.r - FRAME_CENTRE.r + OLD_CENTRE.r,
  });
}

function oldTile(tile: Tile): Record<string, unknown> {
  const coordinates = inOldFrame(tile.coordinates);
  const object = tile.hexobject as HexObject | null;
  const saw = object?.hexobjectKey === 'saw';
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(tile)) {
    if (key === 'regionId' && saw) out.terrain = 'saw';
    if (key === 'coordinates') out[key] = coordinates;
    else if (key !== 'hexobject') out[key] = value;
    else if (saw || !object) out[key] = null;
    else
      out[key] = {
        ...object,
        id: `${coordinates.columnIndex}:${coordinates.rowIndex}:${object.hexobjectKey}`,
      };
  }
  return out;
}

function oldDigest(recipe: BoardRecipeInput): string {
  const prints: string[] = [];
  for (let index = 0; index < SEEDS; index += 1) {
    const built = runBoardPipeline(recipe, {
      boardId: recipe.id,
      seed: `gen-key-02:${index}`,
      params: {},
      game: testGame(),
    });
    const map = JSON.parse(JSON.stringify(built.map.toJSON())) as {
      config: Placement[];
      tiles: Tile[];
    };
    const config = map.config
      .filter((placement) => placement.hexobject?.hexobjectKey !== 'saw')
      .map((placement) => ({ ...placement, coordinates: placement.coordinates.map(inOldFrame) }));
    const old = { ...map, ...OLD_FRAME, config, tiles: map.tiles.map(oldTile) };
    prints.push(JSON.stringify({ map: old, descriptor: built.descriptor }));
  }
  return sha256Hex(prints.join('\n'));
}

describe('REQ-GEN-KEY-02 the battlefield on the 18x17 frame keeps the recorded 13x11 maps', () => {
  it.skip('REQ-GEN-KEY-02 moved back to 13x11 with the saw as relief, the maps give the recorded digests', () => {
    expect({
      battlefield: oldDigest(BATTLEFIELD_CRYPT_MODEL),
      covered: oldDigest(COVERED),
    }).toEqual({
      battlefield: 'b93d00de797cce5786ede8269b6cebbdf969be12315151e1b2498b79d178d0ca',
      covered: '876b17579f87b1706c355cb562e704ba3fe12f67905d526f5ba6fe4d58e544f0',
    });
  });
});
