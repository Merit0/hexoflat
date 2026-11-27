import { EDimension } from '../../../dimensions/dimensions';
import type { BoardRecipeInput } from '../recipe-schema';

export const DELVE_ENTRY_MODEL = {
  id: 'delve-entry',
  dimension: EDimension.UNDERWORLD,
  foreignPlacements: ['stone-wall'],
  version: 3,
  kind: 'generated',
  frame: { columns: 18, rows: 17 },
  biome: 'CAVE',
  background: '/hex-assets/board-hexes/stone-hex.png',
  fog: 'FOG',
  willZone: 'paid',
  entryObject: 'cave-exit',
  fallbackSeed: 'delve-entry-fallback',
  params: { tier: [1, 4] },
  stages: {
    form: [{ kind: 'blobs', count: [2, 3], radius: 2, link: 'chain' }],
    bounds: [{ kind: 'wall', enclose: true }],
    gates: [{ kind: 'entry' }, { kind: 'descent', hidden: true }],
    objects: [
      {
        kind: 'rules',
        rules: [
          {
            id: 'entry-quest',
            pick: 'delve-entry-quest',
            count: 1,
            where: { region: 'entry', freeAround: 3 },
            required: true,
          },
        ],
      },
    ],
    checks: [
      { kind: 'shape', minRegions: 2, minRegionHexes: 19 },
      { kind: 'reachable' },
      { kind: 'required' },
    ],
  },
} satisfies BoardRecipeInput;
