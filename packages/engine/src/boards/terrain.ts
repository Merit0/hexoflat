export const TERRAIN_IDS = [
  'ground',
  'mountain',
  'water',
  'rubble',
  'ledge',
  'oil',
  'saw',
] as const;
export type TerrainId = (typeof TERRAIN_IDS)[number];

export interface TerrainDefinition {
  symbol: string | null;
  passable: boolean;
  alwaysVisible: boolean;
  fill: TerrainId;
  tableRule: string;
}

export const TERRAIN: Record<TerrainId, TerrainDefinition> = {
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
  saw: {
    symbol: null,
    passable: true,
    alwaysVisible: false,
    fill: 'ground',
    tableRule:
      'Put a saw counter on the tile: in a battle a figure that enters it must dodge or be wounded.',
  },
};

export const DEFAULT_TERRAIN: TerrainId = 'ground';

export function isTerrainPassable(terrain: TerrainId | undefined): boolean {
  return TERRAIN[terrain ?? DEFAULT_TERRAIN].passable;
}

export function isTerrainAlwaysVisible(terrain: TerrainId | undefined): boolean {
  return TERRAIN[terrain ?? DEFAULT_TERRAIN].alwaysVisible;
}

export function terrainFromSymbol(symbol: string): TerrainId | null {
  const found = TERRAIN_IDS.find(
    (id) => id !== DEFAULT_TERRAIN && TERRAIN[id].symbol !== null && TERRAIN[id].symbol === symbol,
  );
  return found ?? null;
}
