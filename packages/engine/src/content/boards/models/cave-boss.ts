import { EDimension } from '../../../dimensions/dimensions';
import type { BoardRecipeInput } from '../recipe-schema';

export const CAVE_BOSS_MODEL = {
  id: 'cave-boss',
  dimension: EDimension.UNDERWORLD,
  foreignPlacements: ['chest', 'rock', 'stone-wall'],
  version: 3,
  kind: 'generated',
  frame: { columns: 18, rows: 17 },
  biome: 'CAVE',
  background: '/hex-assets/board-hexes/stone-hex.png',
  fog: 'SIGHT',
  willZone: 'paid',
  entryObject: 'cave-exit',
  fallbackSeed: 'cave-boss-fallback',
  params: { tier: [1, 4] },
  stages: {
    form: [{ kind: 'blobs', count: [4, 5], radius: 2, link: 'branch' }],
    bounds: [{ kind: 'wall', enclose: true, hexobject: 'stone-wall' }],
    gates: [{ kind: 'entry' }, { kind: 'descent', hexobject: 'delve-exit-portal', hidden: true }],
    objects: [
      {
        kind: 'rules',
        rules: [
          { id: 'rocks', pick: 'rock', count: [3, 6], where: { steps: [2, 12], spacing: 1 } },
          {
            id: 'treasure',
            pick: { tag: 'treasure' },
            count: 1,
            where: { region: 'deep', steps: [1, 17], freeAround: 3 },
            required: true,
          },
        ],
      },
      {
        kind: 'squads',
        place: [
          {
            squad: { param: 'boss', default: 'bone-court' },
            spot: 'deep',
            region: 'deep',
            minSteps: 6,
          },
          { squad: 'skeleton-pack', spot: 'treasure' },
          { squad: 'lone-skeleton', spot: 'dead-end' },
        ],
      },
    ],
    checks: [
      { kind: 'shape', minRegions: 4, minRegionHexes: 19 },
      { kind: 'reachable' },
      { kind: 'required' },
      { kind: 'zones-clear' },
    ],
  },
} satisfies BoardRecipeInput;
