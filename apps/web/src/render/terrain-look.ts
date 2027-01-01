import type { CellTypeId } from '@hexoflat/engine/boards/cell-type';

export interface TerrainLook {
  background: string;
  sprite: string | null;
}

const BATTLE_RELIEF_ON_MAP: TerrainLook = {
  background: '/hex-assets/board-hexes/stone-hex.png',
  sprite: null,
};

const COLOURED_GROUNDS = ['snow', 'moss', 'crystal', 'marble', 'stone'] as const;

const TERRAIN_LOOKS: Partial<Record<CellTypeId, TerrainLook>> = {
  mountain: {
    background: '/hex-assets/board-hexes/stone-hex.png',
    sprite: '/hex-assets/hex-resources/rock-token-image.png',
  },
  water: {
    background: '/hex-assets/board-hexes/water-hex.png',
    sprite: null,
  },
  ...Object.fromEntries(
    (['rubble', 'ledge', 'oil'] as const).map((id) => [id, BATTLE_RELIEF_ON_MAP]),
  ),
  ...Object.fromEntries(
    COLOURED_GROUNDS.map((id) => [
      id,
      { background: `/hex-assets/board-hexes/${id}-hex.png`, sprite: null },
    ]),
  ),
};

export function terrainLook(terrain: CellTypeId | undefined): TerrainLook | null {
  return TERRAIN_LOOKS[terrain ?? 'ground'] ?? null;
}

export function terrainLookPaths(): string[] {
  return [
    ...new Set(
      Object.values(TERRAIN_LOOKS).flatMap((look) =>
        look ? [look.background, ...(look.sprite ? [look.sprite] : [])] : [],
      ),
    ),
  ];
}
