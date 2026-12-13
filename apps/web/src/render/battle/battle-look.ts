import type { BattleSide } from '@hexoflat/engine/battle/battle-state';
import type { TerrainId } from '@hexoflat/engine/boards/terrain';
import { CONTENT } from '@hexoflat/engine/content/content-map';
import { BATTLEFIELD_BIOMES, type BattlefieldBiome } from '@hexoflat/engine/battle/battlefield';
import { CREATURE_SPRITES } from '@/render/creature-sprites';
import { LIGHT_NAME_FRAME_URLS } from '@/render/light';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';

const BATTLE_TOKEN_DIR = '/hex-assets/battle-tokens';

export const BATTLE_TERRAIN_TOKENS: Partial<Record<TerrainId, string>> = {
  rubble: `${BATTLE_TOKEN_DIR}/rubble-token.svg`,
  ledge: `${BATTLE_TOKEN_DIR}/ledge-token.svg`,
  oil: `${BATTLE_TOKEN_DIR}/oil-token.svg`,
};

export const BATTLE_GRAVE_SPRITES: Partial<Record<BattleSide, string>> = {
  enemies: CONTENT[HEXOBJECT_KEYS.SKELETOR]?.remainsSpritePath,
};

export const EXAMINED_GRAVE_ALPHA = 0.45;

export function battleFloorSprite(biome: BattlefieldBiome): string {
  return BATTLEFIELD_BIOMES[biome].background;
}

export function battleTokenSprite(key: string): string {
  return (CONTENT as Readonly<Record<string, { spritePath?: string }>>)[key]?.spritePath ?? '';
}

function battleTokenSprites(): string[] {
  return Object.values(
    CONTENT as Readonly<Record<string, { battle?: unknown; spritePath?: string }>>,
  )
    .filter((entry) => entry.battle)
    .map((entry) => entry.spritePath ?? '');
}

export function battleShieldSprite(): string {
  return CONTENT[HEXOBJECT_KEYS.SHIELD]?.spritePath ?? '';
}

export function battleAssetPaths(biome: BattlefieldBiome): string[] {
  return [
    battleFloorSprite(biome),
    ...battleTokenSprites(),
    battleShieldSprite(),
    '/board-assets/hero-board/cracker-heart-icon.png',
    ...Object.values(BATTLE_TERRAIN_TOKENS),
    ...Object.values(LIGHT_NAME_FRAME_URLS),
    ...Object.values(CREATURE_SPRITES),
    ...Object.values(BATTLE_GRAVE_SPRITES),
  ].filter(Boolean);
}

export type BattleOverlayTone =
  | 'heroZone'
  | 'enemyZone'
  | 'ring'
  | 'target'
  | 'selected'
  | 'shield'
  | 'decoy'
  | 'blocked'
  | 'hit'
  | 'dodged';

export const BATTLE_SELECTED_COLOR = 0xe03a32;

export const SAW_SPIN_RADIANS_PER_SECOND = Math.PI * 2;

export const BATTLE_LEGEND_ITEMS = ['saw'] as const;

export const BATTLE_GRAVE_LOOK = {
  stone: 0x8a8f98,
  stoneShade: 0x5d626b,
  outline: 0x23262c,
  engraving: 0x2f333a,
  mound: 0x4a3f33,
  widthTiles: 0.42,
  heightTiles: 0.56,
} as const;
