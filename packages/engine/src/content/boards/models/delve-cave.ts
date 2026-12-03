import { EDimension } from '../../../dimensions/dimensions';
import type { BoardRecipeInput } from '../recipe-schema';

export const DELVE_CAVE_MODEL = {
  id: 'delve-cave',
  dimension: EDimension.UNDERWORLD,
  foreignPlacements: ['chest', 'rock', 'stone-wall'],
  version: 1,
  kind: 'generated',
  frame: { columns: 18, rows: 17 },
  biome: 'CAVE',
  background: '/hex-assets/board-hexes/stone-hex.png',
  fog: 'SIGHT',
  willZone: 'paid',
  entryObject: 'cave-exit',
  fallbackSeed: 'delve-cave-fallback',
  params: { tier: [1, 4] },
  stages: {
    form: [{ kind: 'blobs', count: [4, 5], radius: 2, link: 'branch' }],
    bounds: [{ kind: 'wall', enclose: true, hexobject: 'stone-wall' }],
    gates: [{ kind: 'entry' }, { kind: 'descent', hexobject: 'delve-descent' }],
    objects: [
      {
        kind: 'rules',
        rules: [
          { id: 'rocks', pick: 'rock', count: [3, 6], where: { steps: [2, 12], spacing: 1 } },
        ],
      },
      { kind: 'delve-treasure', chest: 'chest' },
    ],
    checks: [
      { kind: 'shape', minRegions: 4, minRegionHexes: 19 },
      { kind: 'reachable' },
      { kind: 'required' },
      { kind: 'zones-clear' },
    ],
  },
} satisfies BoardRecipeInput;
