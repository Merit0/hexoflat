import { Container, Graphics, Text } from 'pixi.js';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { calcHexPixelPosition } from '@hexoflat/engine/utils/hex-utils';
import { buildHexPolygon } from '@/render/hex-geometry';
import { dashedHexOutline, movePreviewStyle } from '@/render/layers/move-preview-style';

export interface MovePreviewLayerDeps {
  worldContainer: Container;
  getTileSize(): { w: number; h: number };
}

export interface MovePreviewSyncParams {
  segments: readonly IHexCoordinates[];
  reachable: boolean;
  effort: boolean;
  markerCoord: IHexCoordinates | null;
  markerKind: 'move' | 'seen';
  costLabel?: string;
}

export interface MovePreviewLayer {
  sync(params: MovePreviewSyncParams): void;
  destroy(): void;
}

const EFFORT_OUTLINE_WIDTH = 3;

export function createMovePreviewLayer(deps: MovePreviewLayerDeps): MovePreviewLayer {
  const container = new Container();
  container.eventMode = 'none';
  deps.worldContainer.addChild(container);

  const segmentPool: Graphics[] = [];
  const marker = new Container();
  const markerCircle = new Graphics();
  const markerText = new Text({
    text: '',
    style: { fontFamily: 'Cinzel, serif', fontSize: 12, fontWeight: '800', fill: 0xf5fcff },
  });
  markerText.anchor.set(0.5);
  marker.addChild(markerCircle, markerText);
  marker.visible = false;
  container.addChild(marker);

  function getSegmentGraphic(index: number): Graphics {
    let g = segmentPool[index];
    if (!g) {
      g = new Graphics();
      segmentPool[index] = g;
      container.addChildAt(g, index);
    }
    return g;
  }

  function sync(params: MovePreviewSyncParams) {
    const { w, h } = deps.getTileSize();
    const { color, fillAlpha, dashed } = movePreviewStyle(params);

    params.segments.forEach((coord, index) => {
      const g = getSegmentGraphic(index);
      const { x, y } = calcHexPixelPosition({ coordinates: coord }, w, h);
      g.position.set(x, y);
      g.clear();
      g.poly(buildHexPolygon(w, h).points).fill({ color, alpha: fillAlpha });
      if (!dashed) return;
      for (const { from, to } of dashedHexOutline(w, h))
        g.moveTo(from.x, from.y).lineTo(to.x, to.y);
      g.stroke({ color, width: EFFORT_OUTLINE_WIDTH });
    });

    for (let i = params.segments.length; i < segmentPool.length; i++) {
      segmentPool[i].clear();
    }

    const { costLabel, markerCoord, markerKind } = params;
    if (!markerCoord || (markerKind !== 'seen' && costLabel === undefined)) {
      marker.visible = false;
      return;
    }

    marker.visible = true;
    const { x, y } = calcHexPixelPosition({ coordinates: markerCoord }, w, h);
    marker.position.set(x + w / 2, y + h / 2);

    markerCircle.clear();
    markerText.text = costLabel ?? 'SEEN!';
    markerText.style.fontSize = costLabel === undefined ? 10 : 12;
    if (costLabel !== undefined) {
      const width = markerText.width + 12;
      markerCircle
        .roundRect(-width / 2, -10, width, 20, 6)
        .fill(0x151515)
        .stroke({ color });
      return;
    }
    markerCircle
      .circle(0, 0, 18)
      .fill({ color: 0xc2412d, alpha: 0.28 })
      .stroke({ color: 0xc2412d, width: 2 });
  }

  return {
    sync,
    destroy() {
      container.destroy({ children: true });
    },
  };
}
