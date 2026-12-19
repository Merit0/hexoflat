import type { Container } from 'pixi.js';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { WorldWalk } from '@hexoflat/engine/world/server-world';
import { calcHexPixelPosition, coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { HERO_SPRITE } from '@/render/creature-sprites';
import { createHexToken } from '@/render/hex-token';
import { easeOutCubic, runTween, type Tween } from '@/render/tween';
import { PORTAL_FX } from '@/render/portal-fx-config';
import { registerHeroToken } from '@/render/render-stats';

const HERO_SPRITE_URL = HERO_SPRITE;

const MOVE_DURATION_MS = 180;

export interface HeroLayerDeps {
  worldContainer: Container;
  getTileSize(): { w: number; h: number };
}

export interface HeroLayer {
  syncHero(coord: IHexCoordinates | null, motion?: 'move' | 'place'): void;
  playWalk(
    steps: WorldWalk['steps'],
    arrive: (step: WorldWalk['steps'][number]) => void,
  ): Promise<void>;
  playPortalEnter(portal: IHexCoordinates): Promise<void>;
  playPortalExit(portal: IHexCoordinates): Promise<void>;
  releasePortal(): void;
  destroy(): void;
}

export function createHeroLayer(deps: HeroLayerDeps): HeroLayer {
  const token = createHexToken(HERO_SPRITE_URL);
  const { root, body } = token;
  root.visible = false;
  deps.worldContainer.addChild(root);

  let lastCoordKey: string | null = null;
  let heroTarget = { x: 0, y: 0 };
  let portalTween: Tween | null = null;
  let heldByPortal = false;
  let moveTween: Tween | null = null;
  let destroyed = false;
  const unregister = registerHeroToken(
    () => !moveTween && Math.hypot(root.x - heroTarget.x, root.y - heroTarget.y) < 0.5,
  );

  function stopTween() {
    const running = moveTween;
    moveTween = null;
    running?.cancel();
  }

  function tweenTo(targetX: number, targetY: number) {
    stopTween();
    const fromX = root.x;
    const fromY = root.y;
    const running = runTween(MOVE_DURATION_MS, (t) => {
      const eased = easeOutCubic(t);
      if (t === 1) root.position.set(targetX, targetY);
      else root.position.set(fromX + (targetX - fromX) * eased, fromY + (targetY - fromY) * eased);
    });
    moveTween = running;
    void running.done.then(() => {
      if (moveTween === running) moveTween = null;
    });
    return running;
  }

  function syncHero(coord: IHexCoordinates | null, motion: 'move' | 'place' = 'move') {
    const wasVisible = root.visible;
    root.visible = !!coord;
    if (!coord) {
      stopTween();
      lastCoordKey = null;
      return;
    }

    const { w, h } = deps.getTileSize();
    token.layout(w, h);
    if (!portalTween && !heldByPortal) body.position.set(w / 2, h / 2);
    const { x, y } = calcHexPixelPosition({ coordinates: coord }, w, h);
    heroTarget = { x, y };
    const key = coordinateKey(coord);
    const isNewTile = key !== lastCoordKey;
    lastCoordKey = key;

    if (motion === 'move' && wasVisible && isNewTile) return tweenTo(x, y);
    stopTween();
    root.position.set(x, y);
  }

  async function playWalk(
    steps: WorldWalk['steps'],
    arrive: (step: WorldWalk['steps'][number]) => void,
  ): Promise<void> {
    for (const step of steps) {
      await syncHero(step.coordinates)?.done;
      if (destroyed || root.x !== heroTarget.x || root.y !== heroTarget.y) return;
      arrive(step);
    }
  }

  function portalOffset(portal: IHexCoordinates, from: { x: number; y: number }) {
    const { w, h } = deps.getTileSize();
    const centre = calcHexPixelPosition({ coordinates: portal }, w, h);
    return { dx: centre.x - from.x, dy: centre.y - from.y };
  }

  function resetBody() {
    const { w, h } = deps.getTileSize();
    body.position.set(w / 2, h / 2);
    body.scale.set(1);
    body.rotation = 0;
    body.alpha = 1;
  }

  function playPortalEnter(portal: IHexCoordinates): Promise<void> {
    portalTween?.cancel();
    const { w, h } = deps.getTileSize();
    const { dx, dy } = portalOffset(portal, { x: root.x, y: root.y });
    heldByPortal = true;
    portalTween = runTween(PORTAL_FX.enterMs, (t) => {
      const e = easeOutCubic(t);
      body.position.set(w / 2 + dx * e, h / 2 + dy * e);
      body.scale.set(1 - (1 - PORTAL_FX.heroEndScale) * e);
      body.rotation = Math.PI * 2 * e;
      body.alpha = 1 - e;
    });
    return portalTween.done.then(() => {
      portalTween = null;
      body.alpha = 0;
    });
  }

  function playPortalExit(portal: IHexCoordinates): Promise<void> {
    portalTween?.cancel();
    stopTween();
    const { w, h } = deps.getTileSize();
    root.position.set(heroTarget.x, heroTarget.y);
    const { dx, dy } = portalOffset(portal, heroTarget);
    portalTween = runTween(PORTAL_FX.exitMs, (t) => {
      const e = easeOutCubic(t);
      body.position.set(w / 2 + dx * (1 - e), h / 2 + dy * (1 - e));
      body.scale.set(PORTAL_FX.heroEndScale + (1 - PORTAL_FX.heroEndScale) * e);
      body.rotation = Math.PI * 2 * (e - 1);
      body.alpha = e;
    });
    return portalTween.done.then(() => {
      portalTween = null;
      heldByPortal = false;
      resetBody();
    });
  }

  function releasePortal() {
    portalTween?.cancel();
    portalTween = null;
    heldByPortal = false;
    resetBody();
  }

  return {
    syncHero,
    playWalk,
    playPortalEnter,
    playPortalExit,
    releasePortal,
    destroy() {
      destroyed = true;
      portalTween?.cancel();
      stopTween();
      unregister();
      token.destroy();
    },
  };
}
