import { EDimension } from '../../../dimensions/dimensions';
import type { BoardRecipeInput } from '../recipe-schema';

export const DELVE_ENTRY_MODEL = {
  id: 'delve-entry',
  dimension: EDimension.UNDERWORLD,
  foreignPlacements: ['stone-wall'],
  version: 4,
  kind: 'generated',
  frame: { columns: 18, rows: 17 },
  biome: 'CAVE',
  background: '/hex-assets/board-hexes/stone-hex.png',
  fog: 'SIGHT',
  willZone: 'paid',
  entryObject: 'cave-exit',
  fallbackSeed: 'delve-entry-fallback',
  params: { tier: [1, 4] },
  stages: {
    form: [{ kind: 'blobs', count: [2, 3], radius: 2, link: 'chain' }],
    bounds: [{ kind: 'wall', enclose: true, hexobject: 'stone-wall' }],
    gates: [{ kind: 'entry' }, { kind: 'descent', hexobject: 'delve-descent', hidden: true }],
    checks: [
      { kind: 'shape', minRegions: 2, minRegionHexes: 19 },
      { kind: 'reachable' },
      { kind: 'required' },
    ],
  },
} satisfies BoardRecipeInput;
