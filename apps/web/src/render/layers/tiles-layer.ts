import { Container, Sprite } from 'pixi.js';
import { calcHexPixelPosition, coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { HEX_WORLD_SIZE } from '@/render/board-camera';
import { hiddenTileLook, type FogLook } from '@/render/fog-look';
import { applyCoverFit, createHexHitArea, createHexMask } from '@/render/hex-geometry';
import { terrainLook } from '@/render/terrain-look';
import { getTexture, onTextureReady } from '@/render/texture-cache';
import type { BoardSnapshot } from '@/services/world/board-snapshot';

export interface TileAnchor {
  centerX: number;
  top: number;
  bottom: number;
}

type CellView = BoardSnapshot['cells'][number];

interface TilesLayerDeps {
  worldContainer: Container;
  onCellClick: (cell: Extract<CellView, { kind: 'revealed' }>) => void;
  onCellHover?: (cell: CellView | null) => void;
}

interface CellNode {
  root: Container;
  background: Sprite;
  cell: CellView;
  texturePath: string;
  releaseTexture: () => void;
}

export interface TilesLayer {
  container: Container;
  syncCells(cells: BoardSnapshot['cells'], fogLook: FogLook): void;
  destroy(): void;
}

const { w, h } = HEX_WORLD_SIZE;

function bindTexture(sprite: Sprite, path: string): () => void {
  const update = () => {
    sprite.texture = getTexture(path);
    applyCoverFit(sprite, w, h);
  };
  update();
  return onTextureReady(path, update);
}

function setCellInput(root: Container, kind: CellView['kind']): void {
  root.eventMode = kind === 'revealed' ? 'static' : 'none';
  root.cursor = kind === 'revealed' ? 'pointer' : 'default';
}

function destroyNode(node: CellNode): void {
  node.releaseTexture();
  node.root.destroy({ children: true });
}

export function createTilesLayer({
  worldContainer,
  onCellClick,
  onCellHover,
}: TilesLayerDeps): TilesLayer {
  const container = new Container();
  worldContainer.addChild(container);
  const nodes = new Map<string, CellNode>();

  function createNode(cell: CellView, texturePath: string): CellNode {
    const root = new Container();
    const background = new Sprite();
    const mask = createHexMask(w, h);
    const { x, y } = calcHexPixelPosition(cell, w, h);
    root.position.set(x, y);
    root.hitArea = createHexHitArea(w, h);
    root.addChild(mask, background);
    root.mask = mask;
    setCellInput(root, cell.kind);
    const releaseTexture = bindTexture(background, texturePath);
    const node: CellNode = { root, background, cell, texturePath, releaseTexture };
    root.on('pointertap', () => {
      if (node.cell.kind === 'revealed') onCellClick(node.cell);
    });
    root.on('pointerover', () => onCellHover?.(node.cell));
    root.on('pointerout', () => onCellHover?.(null));
    container.addChild(root);
    return node;
  }

  function syncCells(cells: BoardSnapshot['cells'], fogLook: FogLook): void {
    const fogPath = hiddenTileLook(fogLook).url;
    const present = new Set<string>();
    for (const cell of cells) {
      const key = coordinateKey(cell.coordinates);
      present.add(key);
      const texturePath =
        cell.kind === 'revealed'
          ? (terrainLook(cell.cellType)?.background ?? cell.background)
          : fogPath;
      const node = nodes.get(key);
      if (!node) {
        nodes.set(key, createNode(cell, texturePath));
        continue;
      }

      if (node.cell.kind !== cell.kind) setCellInput(node.root, cell.kind);
      node.cell = cell;
      if (node.texturePath !== texturePath) {
        node.releaseTexture();
        node.releaseTexture = bindTexture(node.background, texturePath);
        node.texturePath = texturePath;
      }
    }

    for (const [key, node] of nodes) {
      if (present.has(key)) continue;
      destroyNode(node);
      nodes.delete(key);
    }
  }

  return {
    container,
    syncCells,
    destroy() {
      for (const node of nodes.values()) destroyNode(node);
      nodes.clear();
      container.destroy();
    },
  };
}
