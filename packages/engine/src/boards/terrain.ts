import { CELL_TYPE_IDS, DEFAULT_CELL_TYPE, type CellTypeId } from './cell-type';

export interface TerrainDefinition {
  symbol: string | null;
  passable: boolean;
  alwaysVisible: boolean;
  fill: CellTypeId;
  tableRule: string;
}

export const TERRAIN = {
  ground: {
    symbol: '.',
    passable: true,
    alwaysVisible: false,
    fill: 'ground',
    tableRule: 'Open floor: a figure may stand here and walk through it.',
  },
  mountain: {
    symbol: '^',
    passable: false,
    alwaysVisible: true,
    fill: 'mountain',
    tableRule:
      'A standing mountain tile: no figure may enter it, and it is visible from the start of play.',
  },
  water: {
    symbol: '=',
    passable: false,
    alwaysVisible: false,
    fill: 'water',
    tableRule: 'A blue water tile: no figure may enter it.',
  },
  rubble: {
    symbol: null,
    passable: true,
    alwaysVisible: false,
    fill: 'ground',
    tableRule:
      'Scatter small stones on the tile: in a battle a step onto it costs more Will than a plain step.',
  },
  ledge: {
    symbol: null,
    passable: true,
    alwaysVisible: false,
    fill: 'ground',
    tableRule:
      'Raise the tile on a block: in a battle a step up onto it costs more Will than a plain step.',
  },
  oil: {
    symbol: null,
    passable: true,
    alwaysVisible: false,
    fill: 'ground',
    tableRule:
      'Put a shiny oil counter on the tile: in a battle a figure pushed onto it slides on.',
  },
} satisfies Record<CellTypeId, TerrainDefinition>;

export function isTerrainPassable(terrain: CellTypeId | undefined): boolean {
  return TERRAIN[terrain ?? DEFAULT_CELL_TYPE].passable;
}

export function isTerrainAlwaysVisible(terrain: CellTypeId | undefined): boolean {
  return TERRAIN[terrain ?? DEFAULT_CELL_TYPE].alwaysVisible;
}

export function terrainFromSymbol(symbol: string): CellTypeId | null {
  const found = CELL_TYPE_IDS.find(
    (id) =>
      id !== DEFAULT_CELL_TYPE && TERRAIN[id].symbol !== null && TERRAIN[id].symbol === symbol,
  );
  return found ?? null;
}
