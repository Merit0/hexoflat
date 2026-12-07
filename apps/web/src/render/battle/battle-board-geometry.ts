import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { BattlefieldBiome } from '@hexoflat/engine/battle/battlefield';
import { battlefieldCenter } from '@hexoflat/engine/boards/pipeline/pieces/battlefield';
import { BATTLE_CENTRE } from '@hexoflat/engine/battle/hex-battle-geom';
import { calcHexPixelPosition } from '@hexoflat/engine/utils/hex-utils';
import {
  HEX_WORLD_HEIGHT,
  HEX_WORLD_WIDTH,
  frameWorldRect,
  type WorldPoint,
  type WorldRect,
} from '@/render/board-camera';

export function battleHexWorldPosition(hex: IHexCoordinates): WorldPoint {
  return calcHexPixelPosition({ coordinates: hex }, HEX_WORLD_WIDTH, HEX_WORLD_HEIGHT);
}

const BATTLE_AREAS: Record<BattlefieldBiome, { columns: number; rows: number }> = {
  crypt: { columns: 13, rows: 11 },
};

export function battleAreaWorldRect(biome: BattlefieldBiome): WorldRect {
  const frame = BATTLE_AREAS[biome];
  const area = frameWorldRect({ width: frame.columns, height: frame.rows });
  const from = battleHexWorldPosition(battlefieldCenter({ frame }));
  const to = battleHexWorldPosition(BATTLE_CENTRE);
  return { ...area, x: area.x + to.x - from.x, y: area.y + to.y - from.y };
}
