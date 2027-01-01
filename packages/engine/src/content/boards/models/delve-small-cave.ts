import { EDimension } from '../../../dimensions/dimensions';
import type { BoardRecipeInput } from '../recipe-schema';

export const DELVE_SMALL_CAVE_MODEL = {
  id: 'delve-small-cave',
  dimension: EDimension.UNDERWORLD,
  version: 2,
  kind: 'generated',
  frame: { columns: 18, rows: 17 },
  biome: 'CAVE',
  background: '/hex-assets/board-hexes/stone-hex.png',
  fog: 'SIGHT',
  willZone: 'paid',
  fallbackSeed: 'delve-small-cave-fallback',
  params: { tier: [1, 4] },
  stages: {
    form: [{ kind: 'blobs', count: 1, radius: 2, link: 'chain' }],
    bounds: [{ kind: 'wall', enclose: true, terrain: 'mountain' }],
    gates: [{ kind: 'doorway' }],
    checks: [{ kind: 'shape', minRegions: 1, minRegionHexes: 19 }],
  },
} satisfies BoardRecipeInput;
