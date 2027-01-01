import { EDimension } from '../../../dimensions/dimensions';
import type { BoardRecipeInput } from '../recipe-schema';

export const DELVE_CAVE_MODEL = {
  id: 'delve-cave',
  dimension: EDimension.UNDERWORLD,
  version: 2,
  kind: 'generated',
  frame: { columns: 18, rows: 17 },
  biome: 'CAVE',
  background: '/hex-assets/board-hexes/stone-hex.png',
  fog: 'SIGHT',
  willZone: 'paid',
  fallbackSeed: 'delve-cave-fallback',
  params: { tier: [1, 4] },
  stages: {
    form: [{ kind: 'blobs', count: [4, 5], radius: 2, link: 'branch' }],
    bounds: [{ kind: 'wall', enclose: true, terrain: 'mountain' }],
    gates: [{ kind: 'doorway' }],
    checks: [{ kind: 'shape', minRegions: 4, minRegionHexes: 19 }],
  },
} satisfies BoardRecipeInput;
