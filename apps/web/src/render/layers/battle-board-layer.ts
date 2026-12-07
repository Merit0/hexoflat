import { Container, Sprite, type FederatedPointerEvent, type Ticker } from 'pixi.js';
import type { BoardFieldInput, FieldToken } from '@hexoflat/engine/boards/board-field';
import { tokensAt } from '@hexoflat/engine/boards/board-field';
import { tokenCan, type BattleCapability } from '@hexoflat/engine/battle/battle-field';
import type { BattlefieldBiome } from '@hexoflat/engine/battle/battlefield';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type { TileAnchor } from '@/render/layers/tiles-layer';
import { createHexHitArea, createHexMask } from '@/render/hex-geometry';
import { applyObjectFit } from '@/render/object-fit';
import { getTexture, onTextureReady } from '@/render/texture-cache';
import {
  BATTLE_TERRAIN_TOKENS,
  SAW_SPIN_RADIANS_PER_SECOND,
  battleFloorSprite,
  battleTokenSprite,
} from '@/render/battle/battle-look';
import { subscribeTicker } from '@/render/ticker-subscription';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { parseCoordinateKey } from '@hexoflat/engine/boards/board-cell-map';

export interface BattleLayerDeps {
  worldContainer: Container;
  ticker: Ticker;
  tileSize: { w: number; h: number };
  positionOf(hex: IHexCoordinates): { x: number; y: number };
  onHexTap?: (hex: IHexCoordinates) => void;
  onHexHover?: (hex: IHexCoordinates) => void;
  onHexPointer?: (hex: IHexCoordinates | null, anchor: TileAnchor | null) => void;
}

export interface BattleBoardSyncParams {
  biome: BattlefieldBiome;
  field: BoardFieldInput;
}

type BattleToken = FieldToken<BoardFieldInput>;

const BELOW_RELIEF: readonly BattleCapability[] = ['blocks'];
const ABOVE_RELIEF: readonly BattleCapability[] = ['hazard', 'pushable'];

function tokensWith(tokens: BattleToken[], order: readonly BattleCapability[]): BattleToken[] {
  return order.flatMap((capability) => tokens.filter((token) => tokenCan(token, capability)));
}

export interface BattleBoardLayer {
  sync(params: BattleBoardSyncParams): void;
  setVisible(visible: boolean): void;
  destroy(): void;
}

type Fit = (sprite: Sprite) => void;

export function createBattleBoardLayer(deps: BattleLayerDeps): BattleBoardLayer {
  const { w, h } = deps.tileSize;
  const container = new Container();
  deps.worldContainer.addChild(container);
  let blades: Sprite[] = [];
  let unsubscribers: Array<() => void> = [];
  let unsubscribeSpin: (() => void) | null = null;

  const coverTile: Fit = (sprite) => applyObjectFit(sprite, w, h, EHexobjectGroup.CONSTRUCTION);
  const spinningTile: Fit = (sprite) => {
    sprite.anchor.set(0);
    coverTile(sprite);
    const { x, y } = sprite.position;
    sprite.anchor.set(0.5);
    sprite.position.set(x + sprite.width / 2, y + sprite.height / 2);
  };

  function textured(path: string, fit: Fit): Sprite {
    const sprite = new Sprite(getTexture(path));
    fit(sprite);
    unsubscribers.push(
      onTextureReady(path, () => {
        sprite.texture = getTexture(path);
        fit(sprite);
      }),
    );
    return sprite;
  }

  const spin = (ticker: Ticker) => {
    const step = (SAW_SPIN_RADIANS_PER_SECOND * ticker.deltaMS) / 1000;
    for (const blade of blades) blade.rotation += step;
  };

  function setSpinning(on: boolean) {
    unsubscribeSpin?.();
    unsubscribeSpin = null;
    if (on && blades.length) {
      unsubscribeSpin = subscribeTicker(deps.ticker, spin, {
        source: 'battle-board-layer saw spin',
        onFailure: () => (unsubscribeSpin = null),
      });
    }
  }

  function anchorOf(tile: Container, event: FederatedPointerEvent): TileAnchor {
    const offsetX = event.clientX - event.global.x;
    const offsetY = event.clientY - event.global.y;
    const top = tile.toGlobal({ x: w / 2, y: 0 });
    const bottom = tile.toGlobal({ x: w / 2, y: h });
    return { centerX: top.x + offsetX, top: top.y + offsetY, bottom: bottom.y + offsetY };
  }

  function tileAt(hex: IHexCoordinates, layers: Sprite[]): Container {
    const tile = new Container();
    const mask = createHexMask(w, h);
    tile.addChild(mask, ...layers);
    tile.mask = mask;
    const { x, y } = deps.positionOf(hex);
    tile.position.set(x, y);
    if (deps.onHexTap) {
      tile.eventMode = 'static';
      tile.hitArea = createHexHitArea(w, h);
      tile.on('pointertap', () => deps.onHexTap?.(hex));
      tile.on('pointerover', (event) => {
        deps.onHexHover?.(hex);
        deps.onHexPointer?.(hex, anchorOf(tile, event));
      });
      tile.on('pointermove', (event) => deps.onHexPointer?.(hex, anchorOf(tile, event)));
      tile.on('pointerout', () => deps.onHexPointer?.(null, null));
    }
    return tile;
  }

  function tokenSprite(token: BattleToken): Sprite {
    const spinning = tokenCan(token, 'hazard');
    const sprite = textured(battleTokenSprite(token.key), spinning ? spinningTile : coverTile);
    if (spinning) blades.push(sprite);
    return sprite;
  }

  function drawTile(floor: string, field: BoardFieldInput, hex: IHexCoordinates): Sprite[] {
    const tokens = tokensAt(field, hex);
    const layers = [
      textured(floor, coverTile),
      ...tokensWith(tokens, BELOW_RELIEF).map(tokenSprite),
    ];
    const relief = BATTLE_TERRAIN_TOKENS[field.cells[coordinateKey(hex)]];
    if (relief) layers.push(textured(relief, coverTile));
    return [...layers, ...tokensWith(tokens, ABOVE_RELIEF).map(tokenSprite)];
  }

  function clear() {
    for (const unsubscribe of unsubscribers) unsubscribe();
    unsubscribers = [];
    blades = [];
    container.removeChildren().forEach((child) => child.destroy({ children: true }));
  }

  function sync({ biome, field }: BattleBoardSyncParams) {
    clear();
    const floor = battleFloorSprite(biome);
    for (const key of Object.keys(field.cells)) {
      const hex = parseCoordinateKey(key);
      container.addChild(tileAt(hex, drawTile(floor, field, hex)));
    }
    setSpinning(container.visible);
  }

  return {
    sync,
    setVisible(visible: boolean) {
      container.visible = visible;
      setSpinning(visible);
    },
    destroy() {
      setSpinning(false);
      clear();
      container.destroy({ children: true });
    },
  };
}
