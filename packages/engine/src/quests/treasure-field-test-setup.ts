import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { EDimension } from '../dimensions/dimensions';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import { runBoardPipeline, type PipelineBoard } from '../boards/pipeline/run-board-pipeline';
import type { SeekerBoard } from './quest-state';
import { testGame } from '../world/game-boards-test-setup';

export const RING_FIXTURE = {
  id: 'treasure-seeker-map',
  dimension: EDimension.EARTH,
  foreignPlacements: [],
  version: 1,
  kind: 'generated',
  layout: 'extended',
  frame: { columns: 26, rows: 20 },
  background: '/hex-assets/board-hexes/stone-hex.png',
  fog: 'SIGHT',
  stages: {
    form: [{ kind: 'seeker-field', center: { q: 12, r: 12 }, radius: 6, edgeGapChance: 0.35 }],
    bounds: [
      {
        kind: 'seeker-border',
        center: { q: 12, r: 12 },
        radius: 7,
        pattern: ['tree', 'rock', 'rock'],
      },
    ],
    gates: [{ kind: 'seeker-camp', hexobject: 'camping-entrance' }],
  },
} satisfies BoardRecipeInput;

export interface TreasureField extends SeekerBoard {
  start: IHexCoordinates;
  exit: IHexCoordinates;
  map: PipelineBoard['map'];
  descriptor: PipelineBoard['descriptor'];
}

export function createTreasureField(seed: string): TreasureField {
  const generated = runBoardPipeline(RING_FIXTURE, {
    boardId: RING_FIXTURE.id,
    seed,
    game: testGame(),
  });
  const floor = generated.regions.find((region) => region.id === 'field')!.cells;
  const start = generated.regions.find((region) => region.id === 'start')!.cells[0];
  const exit = generated.regions.find((region) => region.id === 'exit')!.cells[0];
  return {
    floor,
    start,
    exit,
    map: generated.map,
    tokenMap: generated.map,
    descriptor: generated.descriptor,
  };
}
