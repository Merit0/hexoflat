import { EDimension } from '../../dimensions/dimensions';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../../registry/hexobjects-registry';
import { TREASURE_SEEKER_MAP_KEY } from '../../registry/quest-map-key';
import type { WillZone } from '../../knowledge/will-zone';
import type { BoardRecipeInput } from './recipe-schema';
import type { StaticBoardDrawing } from './schemas';
import { staticRecipe } from './recipes/static-recipe';
import { CAMPING_BOARD } from './static/camping';
import { SILESIA_BOARD } from './static/silesia';
import { SILESIA_NORTH_BOARD } from './static/silesia-north';
import { SILESIA_WEST_BOARD } from './static/silesia-west';
import { SILESIA_EAST_BOARD } from './static/silesia-east';
import { SILESIA_SOUTH_BOARD } from './static/silesia-south';
import { CAVE_MODEL } from './models/cave';
import { CAVE_BOSS_MODEL } from './models/cave-boss';
import { DELVE_ENTRY_MODEL } from './models/delve-entry';
import { DELVE_CAVE_MODEL } from './models/delve-cave';
import { BATTLEFIELD_CRYPT_MODEL } from './models/battlefield-crypt';
import { TREASURE_SEEKER_MAP_MODEL } from './models/treasure-seeker-map';

export type BoardOrigin = 'static' | 'generated';
export type BoardRole = 'camp' | 'surface' | 'delve' | 'battlefield' | 'quest';

export interface AtlasPosition {
  x: number;
  y: number;
}

interface BoardRow<R extends BoardRole> {
  origin: BoardOrigin;
  role: R;
  dimension: EDimension;
  recipe: BoardRecipeInput;
}

export interface LocationBoardRow<R extends BoardRole = BoardRole> extends BoardRow<R> {
  location: true;
  title: string;
  willZone: WillZone;
  drawing?: StaticBoardDrawing;
  atlas?: AtlasPosition;
}

export interface RecipeBoardRow<R extends BoardRole = BoardRole> extends BoardRow<R> {
  location: false;
}

export type BoardCatalogueRow = LocationBoardRow | RecipeBoardRow;

function campBoard(title: string, drawing: StaticBoardDrawing): LocationBoardRow<'camp'> {
  return {
    location: true,
    origin: 'static',
    role: 'camp',
    dimension: drawing.dimension,
    willZone: 'free',
    title,
    drawing,
    recipe: staticRecipe(drawing, {
      fog: 'ALL_REVEALED',
      entryObject: HEXOBJECT_KEYS.HOMELAND_GATE,
    }),
  };
}

export function surfaceBoard(
  title: string,
  drawing: StaticBoardDrawing,
  atlas: AtlasPosition,
  entryObject?: THexobjectKey,
): LocationBoardRow<'surface'> {
  return {
    location: true,
    origin: 'static',
    role: 'surface',
    dimension: drawing.dimension,
    willZone: 'paid',
    title,
    drawing,
    atlas,
    recipe: staticRecipe(drawing, { fog: 'FOG', entryObject }),
  };
}

function delveLocation(title: string, recipe: BoardRecipeInput): LocationBoardRow<'delve'> {
  return {
    location: true,
    origin: 'generated',
    role: 'delve',
    dimension: recipe.dimension,
    willZone: 'paid',
    title,
    recipe,
  };
}

function generatedBoard<R extends BoardRole>(role: R, recipe: BoardRecipeInput): RecipeBoardRow<R> {
  return { location: false, origin: 'generated', role, dimension: recipe.dimension, recipe };
}

export const BOARD_CATALOGUE = {
  camping: campBoard('Camping', CAMPING_BOARD),
  silesia: surfaceBoard('Silesia', SILESIA_BOARD, { x: 0, y: 0 }, HEXOBJECT_KEYS.CAMPING_ENTRANCE),
  'silesia-north': surfaceBoard('Silesia North', SILESIA_NORTH_BOARD, { x: 0, y: -1 }),
  'silesia-west': surfaceBoard('Silesia West', SILESIA_WEST_BOARD, { x: -1, y: 0 }),
  'silesia-east': surfaceBoard('Silesia East', SILESIA_EAST_BOARD, { x: 1, y: 0 }),
  'silesia-south': surfaceBoard('Silesia South', SILESIA_SOUTH_BOARD, { x: 0, y: 1 }),
  cave: delveLocation('Skeletor Kingdom', CAVE_MODEL),
  'cave-boss': generatedBoard('delve', CAVE_BOSS_MODEL),
  'delve-entry': generatedBoard('delve', DELVE_ENTRY_MODEL),
  'delve-cave': generatedBoard('delve', DELVE_CAVE_MODEL),
  'battlefield-crypt': generatedBoard('battlefield', BATTLEFIELD_CRYPT_MODEL),
  [TREASURE_SEEKER_MAP_KEY]: generatedBoard('quest', TREASURE_SEEKER_MAP_MODEL),
} satisfies Record<string, BoardCatalogueRow>;

export const DIMENSION_MAIN_BOARD = {
  [EDimension.EARTH]: 'silesia',
} as const satisfies Partial<Record<EDimension, keyof typeof BOARD_CATALOGUE>>;
