import type { THexobject } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { Container, Graphics, Sprite, Text, Texture, type FederatedPointerEvent } from 'pixi.js';
import type { IHexTile } from '@hexoflat/engine/map/models/hex-tile-model';
import { calcHexPixelPosition, coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { applyCoverFit, createHexHitArea, createHexMask, drawHexMask } from '@/render/hex-geometry';
import { getTexture, onTextureReady } from '@/render/texture-cache';
import { applyObjectFit } from '@/render/object-fit';
import { terrainLook } from '@/render/terrain-look';
import { hiddenTileLook, type FogLook } from '@/render/fog-look';
import { getObjectLightName, LIGHT_NAME_FRAME_URLS } from '@/render/light';
import { tokenLightUrl, tokenSpriteUrl } from '@/render/token-look';
import { easeOutCubic, runTween, type Tween } from '@/render/tween';

import { syncSecretPathNumber } from './secret-path-number';

const DEFAULT_BG_URL = '/hex-assets/placement-hex.png';
const OBJECT_REVEAL_MS = 280;
export const EMPTY_CHEST_ALPHA = 0.45;

export interface TileAnchor {
  centerX: number;
  top: number;
  bottom: number;
}

export interface TilePointer {
  x: number;
  y: number;
  anchor: TileAnchor;
}

export interface TilesLayerDeps {
  worldContainer: Container;
  getToken(tile: IHexTile): THexobject | null;
  getTileSize(): { w: number; h: number };
  onTileHover: (tile: IHexTile, point: TilePointer) => void;
  onTileMove?: (tile: IHexTile, point: TilePointer) => void;
  onTileLeave?: (tile: IHexTile) => void;
  onTileClick: (tile: IHexTile) => void;
  /** Dev board panel's "show whole board" toggle — render only, never changes tile.isRevealed. */
  isForceRevealed?(): boolean;
  /** Dev board panel's zone-outline toggle — a Pixi tint per tile, or null for no tint. */
  getZoneTint?(tile: IHexTile): number | null;
  /** How hidden tiles look on the current board: clouds on the world, the mist hex in dungeons. */
  getFogLook?(): FogLook;
  /** A loot item still flying to this hex keeps its tile sprite hidden until it lands. */
  isObjectHidden?(key: string): boolean;
  takeObjectReveal?(tile: IHexTile): boolean;
}

interface TileNode {
  root: Container;
  mask: Graphics;
  bg: Sprite;
  frame: Sprite;
  sprite: Sprite;
  lockChip: Text | null;
  secretPathNumber: Text | null;
  unsubscribers: Array<() => void>;
  tile: IHexTile;
  reveal: Tween | null;
}

export interface TilesLayer {
  container: Container;
  /**
   * `dirtyKeys` (from `coordinateKey`) limits mask/hitArea/position/texture
   * recompute to just those tiles — pass omitted/undefined for a full sync
   * (initial mount, a tile-size change, or a wholesale tile-array swap).
   * Node creation for never-seen tiles and pruning of removed ones always
   * runs over the full `tiles` array regardless, since dirty tracking only
   * covers *mutated* tiles, not additions/removals.
   */
  syncTiles(tiles: IHexTile[], dirtyKeys?: Set<string>): void;
  syncLockChips(tiles: IHexTile[]): void;
  destroy(): void;
}

function constructionLockLabel(tile: IHexTile, hexobject: THexobject | null): string | null {
  if (!tile.isRevealed || !hexobject) return null;
  if (hexobject.groupType !== EHexobjectGroup.CONSTRUCTION) return null;

  if (!hexobject.isInteractable && hexobject.construction.isLocked) {
    return 'locked';
  }

  return null;
}

function gearLightUrl(hexobject: THexobject | null): string | null {
  if (!hexobject) return null;
  if (hexobject.token) return tokenLightUrl(hexobject.token);
  const tone = getObjectLightName(hexobject);
  return tone ? LIGHT_NAME_FRAME_URLS[tone] : null;
}

function objectSpritePath(hexobject: THexobject | null): string | undefined {
  if (!hexobject) return undefined;
  if (hexobject.hexobjectKey === HEXOBJECT_KEYS.DELVE_DESCENT)
    return '/hex-assets/hex-constructs/delve-descent-token-image.png';
  return hexobject.token ? tokenSpriteUrl(hexobject.token) : hexobject.spritePath;
}

function applyTexture(sprite: Sprite, path: string, node: TileNode, fit: () => void) {
  sprite.texture = getTexture(path);
  fit();

  const unsubscribe = onTextureReady(path, () => {
    sprite.texture = getTexture(path);
    fit();
  });
  node.unsubscribers.push(unsubscribe);
}

function objectAlpha(tile: IHexTile, deps: TilesLayerDeps): number {
  if (deps.isObjectHidden?.(coordinateKey(tile.coordinates))) return 0;
  return deps.getToken(tile)?.hexobjectKey === HEXOBJECT_KEYS.CHEST_OPEN ? EMPTY_CHEST_ALPHA : 1;
}

function revealObject(node: TileNode, deps: TilesLayerDeps): void {
  if (node.sprite.texture === Texture.EMPTY || !deps.takeObjectReveal?.(node.tile)) return;
  node.reveal?.cancel();
  node.sprite.alpha = 0;
  const reveal = runTween(OBJECT_REVEAL_MS, (progress) => {
    node.sprite.alpha = easeOutCubic(progress) * objectAlpha(node.tile, deps);
  });
  node.reveal = reveal;
  void reveal.done.then(() => {
    if (node.reveal !== reveal) return;
    node.reveal = null;
    if (!node.sprite.destroyed) node.sprite.alpha = objectAlpha(node.tile, deps);
  });
}

function syncTileVisual(node: TileNode, tile: IHexTile, deps: TilesLayerDeps) {
  for (const unsub of node.unsubscribers) unsub();
  node.unsubscribers = [];

  const object = deps.getToken(tile);
  const displayRevealed = tile.isRevealed || (deps.isForceRevealed?.() ?? false);

  const bgFit = () => {
    const { w, h } = deps.getTileSize();
    applyCoverFit(node.bg, w, h);
  };

  const hidden = hiddenTileLook(deps.getFogLook?.() ?? 'clouds');
  const look = displayRevealed ? terrainLook(tile.terrain) : null;
  if (displayRevealed) {
    applyTexture(
      node.bg,
      look?.background ?? object?.tileBackground ?? (tile.hexBackgroundImagePath || DEFAULT_BG_URL),
      node,
      bgFit,
    );
  } else {
    applyTexture(node.bg, hidden.url, node, bgFit);
  }
  node.bg.tint = deps.getZoneTint?.(tile) ?? 0xffffff;

  const gearLight = displayRevealed ? gearLightUrl(object) : null;
  if (gearLight) {
    const frameFit = () => {
      const { w, h } = deps.getTileSize();
      applyCoverFit(node.frame, w, h);
    };
    applyTexture(node.frame, gearLight, node, frameFit);
  } else {
    node.frame.texture = Texture.EMPTY;
  }

  const drawnByPortalLayer = object?.hexobjectKey === HEXOBJECT_KEYS.RETURN_PORTAL;
  const spritePath =
    displayRevealed && !drawnByPortalLayer ? (objectSpritePath(object) ?? look?.sprite) : null;
  if (!node.reveal) node.sprite.alpha = objectAlpha(tile, deps);
  if (spritePath) {
    const spriteFit = () => {
      const { w, h } = deps.getTileSize();
      applyObjectFit(node.sprite, w, h, deps.getToken(tile)?.groupType);
      revealObject(node, deps);
    };
    applyTexture(node.sprite, spritePath, node, spriteFit);
  } else {
    node.sprite.texture = Texture.EMPTY;
  }
}

export function createTilesLayer(deps: TilesLayerDeps): TilesLayer {
  const container = new Container();
  deps.worldContainer.addChild(container);

  const nodes = new Map<string, TileNode>();

  function createNode(tile: IHexTile): TileNode {
    const { w, h } = deps.getTileSize();
    const root = new Container();
    root.eventMode = 'static';
    root.cursor = 'pointer';
    root.hitArea = createHexHitArea(w, h);

    const mask = createHexMask(w, h);
    const bg = new Sprite();
    const frame = new Sprite();
    const sprite = new Sprite();

    root.addChild(mask, bg, frame, sprite);
    root.mask = mask;
    container.addChild(root);

    const node: TileNode = {
      root,
      mask,
      bg,
      frame,
      sprite,
      lockChip: null,
      secretPathNumber: null,
      unsubscribers: [],
      tile,
      reveal: null,
    };

    const pointerOf = (event: FederatedPointerEvent): TilePointer => {
      const { w, h } = deps.getTileSize();
      const offsetX = event.clientX - event.global.x;
      const offsetY = event.clientY - event.global.y;
      const top = root.toGlobal({ x: w / 2, y: 0 });
      const bottom = root.toGlobal({ x: w / 2, y: h });
      return {
        x: event.clientX,
        y: event.clientY,
        anchor: {
          centerX: top.x + offsetX,
          top: top.y + offsetY,
          bottom: bottom.y + offsetY,
        },
      };
    };

    root.on('pointertap', () => deps.onTileClick(node.tile));
    root.on('pointerover', (event) => deps.onTileHover(node.tile, pointerOf(event)));
    root.on('pointermove', (event) => deps.onTileMove?.(node.tile, pointerOf(event)));
    root.on('pointerout', () => deps.onTileLeave?.(node.tile));

    return node;
  }

  function positionNode(node: TileNode, tile: IHexTile, w: number, h: number) {
    const { x, y } = calcHexPixelPosition(tile, w, h);
    node.root.position.set(x, y);
  }

  function syncTiles(tiles: IHexTile[], dirtyKeys?: Set<string>) {
    const { w, h } = deps.getTileSize();
    const seen = new Set<string>();

    for (const tile of tiles) {
      const key = coordinateKey(tile.coordinates);
      seen.add(key);

      let node = nodes.get(key);
      const isNewNode = !node;
      if (!node) {
        node = createNode(tile);
        nodes.set(key, node);
      }
      node.tile = tile;

      if (!dirtyKeys || isNewNode || dirtyKeys.has(key)) {
        drawHexMask(node.mask, w, h);
        applyCoverFit(node.bg, w, h);
        applyCoverFit(node.frame, w, h);
        applyObjectFit(node.sprite, w, h, deps.getToken(tile)?.groupType);
        node.root.hitArea = createHexHitArea(w, h);

        positionNode(node, tile, w, h);
        syncTileVisual(node, tile, deps);
        node.secretPathNumber = syncSecretPathNumber(
          node.root,
          node.secretPathNumber,
          tile.isRevealed ? tile.secretPathNumber : undefined,
          { w, h },
        );
      }
    }

    for (const [key, node] of nodes) {
      if (seen.has(key)) continue;
      node.reveal?.cancel();
      for (const unsub of node.unsubscribers) unsub();
      node.root.destroy({ children: true });
      nodes.delete(key);
    }
  }

  function syncLockChips(tiles: IHexTile[]) {
    for (const tile of tiles) {
      const node = nodes.get(coordinateKey(tile.coordinates));
      if (!node) continue;

      const label = constructionLockLabel(tile, deps.getToken(tile));
      const { w, h } = deps.getTileSize();

      if (!label) {
        if (node.lockChip) {
          node.lockChip.destroy();
          node.lockChip = null;
        }
        continue;
      }

      if (!node.lockChip) {
        node.lockChip = new Text({
          text: label,
          style: {
            fontFamily: 'Cinzel, serif',
            fontSize: 11,
            fontWeight: '800',
            fill: 0xf2e9d3,
            letterSpacing: 1,
          },
        });
        node.lockChip.anchor.set(0.5);
        node.root.addChild(node.lockChip);
      }

      node.lockChip.text = label;
      node.lockChip.position.set(w / 2, h / 2);
    }
  }

  return {
    container,
    syncTiles,
    syncLockChips,
    destroy() {
      for (const node of nodes.values()) {
        node.reveal?.cancel();
        for (const unsub of node.unsubscribers) unsub();
        node.root.destroy({ children: true });
      }
      nodes.clear();
      container.destroy({ children: true });
    },
  };
}
