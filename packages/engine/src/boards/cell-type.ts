export const CELL_TYPE_IDS = Object.freeze([
  'ground',
  'mountain',
  'water',
  'rubble',
  'ledge',
  'oil',
  'snow',
  'moss',
  'crystal',
  'marble',
  'stone',
] as const);
export type CellTypeId = (typeof CELL_TYPE_IDS)[number];

export const DEFAULT_CELL_TYPE: CellTypeId = 'ground';
