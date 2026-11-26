import { Container, Graphics } from 'pixi.js';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { calcHexPixelPosition } from '@hexoflat/engine/utils/hex-utils';
import { buildHexPolygon } from '@/render/hex-geometry';

const SURFACE_FILL = { color: 0x2a1719, alpha: 0.55 };
const DELVE_FILL = { color: 0x7a2a24, alpha: 0.28 };
const WATCHED_HEX_SCALE = 0.94;

export interface SquadWatchLayerDeps {
  worldContainer: Container;
  getTileSize(): { w: number; h: number };
}

export interface SquadWatchLayerData {
  hexes: IHexCoordinates[];
  inDelve: boolean;
}

export interface SquadWatchLayer {
  sync(data: SquadWatchLayerData): void;
  destroy(): void;
}

function scaledPolygon(w: number, h: number, scale: number, dx: number, dy: number): number[] {
  const points = buildHexPolygon(w * scale, h * scale).points;
  return points.map((value, i) =>
    i % 2 === 0 ? value + dx + (w * (1 - scale)) / 2 : value + dy + (h * (1 - scale)) / 2,
  );
}

export function createSquadWatchLayer(deps: SquadWatchLayerDeps): SquadWatchLayer {
  const layer = new Graphics();
  layer.eventMode = 'none';
  deps.worldContainer.addChild(layer);

  function sync({ hexes, inDelve }: SquadWatchLayerData) {
    const { w, h } = deps.getTileSize();
    layer.clear();
    for (const coord of hexes) {
      const { x, y } = calcHexPixelPosition({ coordinates: coord }, w, h);
      layer
        .poly(scaledPolygon(w, h, WATCHED_HEX_SCALE, x, y))
        .fill(inDelve ? DELVE_FILL : SURFACE_FILL)
        .stroke({ color: 0x7a2a24, width: 2, alpha: inDelve ? 0.38 : 1 });
    }
  }

  return {
    sync,
    destroy() {
      layer.destroy();
    },
  };
}
