import { EDimension } from '../../dimensions/dimensions';
import { RecipeSchema, type BoardRecipeInput } from '../../content/boards/recipe-schema';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../../registry/hexobjects-registry';
import { contentKey } from '../../content/content-keys';
import { deriveStream } from '../../utils/random-seeded';
import { BoardCellMap } from '../board-cell-map';
import type { ResolvedCell } from '../resolved-cell';
import { BoardTrace } from './trace';
import type { BoardDraft, PieceContext } from './types';

const FRAME = { columns: 13, rows: 11 };

const withObject = (hexobjectKey: THexobjectKey): ResolvedCell => ({
  exists: true,
  hexobject: { hexobjectKey },
});

const CELLS: Record<string, ResolvedCell> = {
  '.': { exists: true },
  '#': withObject(HEXOBJECT_KEYS.STONE_WALL),
  X: withObject(HEXOBJECT_KEYS.CAVE_EXIT),
  T: withObject(HEXOBJECT_KEYS.CHEST),
  F: { exists: true, regionId: 'field' },
  S: { ...withObject(contentKey('saw')), regionId: 'field' },
  L: { exists: true, regionId: 'field', terrain: 'ledge' },
  B: { ...withObject(HEXOBJECT_KEYS.ROCK), regionId: 'field' },
};

export function draftFrom(rows: string[]): BoardDraft {
  const cellMap = new BoardCellMap();
  rows.forEach((row, rowIndex) => {
    row.split(' ').forEach((symbol, columnIndex) => {
      const cell = CELLS[symbol];
      if (cell) cellMap.set({ columnIndex, rowIndex }, { ...cell });
    });
  });
  return {
    boardId: 'test',
    frame: FRAME,
    background: '',
    entryObject: HEXOBJECT_KEYS.CAVE_EXIT,
    wallObject: HEXOBJECT_KEYS.STONE_WALL,
    cellMap,
    regions: [],
    links: [],
    trace: new BoardTrace(),
  };
}

export function pieceContext(seed: string): PieceContext {
  return {
    recipe: RecipeSchema.parse(probeRecipe({ form: [] })),
    seed,
    params: {},
    rng: deriveStream(seed, 'piece-test'),
  };
}

export function probeRecipe(stages: BoardRecipeInput['stages']): BoardRecipeInput {
  return {
    id: 'piece-probe',
    dimension: EDimension.UNDERWORLD,
    foreignPlacements: ['stone-wall', 'rock', 'chest'],
    version: 1,
    kind: 'generated',
    frame: FRAME,
    background: '',
    fog: 'NONE',
    stages,
  };
}

export function cellKeys(draft: BoardDraft, matches: (cell: ResolvedCell) => boolean): string[] {
  return [...draft.cellMap.entries()].filter(([, cell]) => matches(cell)).map(([key]) => key);
}
