import type { Container } from 'pixi.js';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { WorldWalk } from '@hexoflat/engine/world/server-world';
import { calcHexPixelPosition, coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { HERO_SPRITE } from '@/render/creature-sprites';
import { createHexToken } from '@/render/hex-token';
import { easeOutCubic, runTween, type Tween } from '@/render/tween';
import { registerHeroToken } from '@/render/render-stats';

const HERO_SPRITE_URL = HERO_SPRITE;

const MOVE_DURATION_MS = 180;

export interface HeroLayerDeps {
  worldContainer: Container;
  getTileSize(): { w: number; h: number };
}

export interface HeroLayer {
  syncHero(coord: IHexCoordinates | null): void;
  placeHero(coord: IHexCoordinates | null): void;
  playWalk(
    steps: WorldWalk['steps'],
    arrive: (step: WorldWalk['steps'][number]) => void,
  ): Promise<void>;
  destroy(): void;
}

export function createHeroLayer(deps: HeroLayerDeps): HeroLayer {
  const token = createHexToken(HERO_SPRITE_URL);
  const { root, body } = token;
  root.visible = false;
  deps.worldContainer.addChild(root);

  let lastCoordKey: string | null = null;
  let heroTarget = { x: 0, y: 0 };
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
      root.position.set(fromX + (targetX - fromX) * eased, fromY + (targetY - fromY) * eased);
    });
    moveTween = running;
    return running.done.then(() => {
      if (moveTween !== running) return false;
      moveTween = null;
      root.position.set(targetX, targetY);
      return true;
    });
  }

  function layoutHero(coord: IHexCoordinates | null): void {
    root.visible = !!coord;
    lastCoordKey = coord ? coordinateKey(coord) : null;
    if (!coord) {
      return;
    }

    const { w, h } = deps.getTileSize();
    token.layout(w, h);
    body.position.set(w / 2, h / 2);
    heroTarget = calcHexPixelPosition({ coordinates: coord }, w, h);
  }

  function placeHero(coord: IHexCoordinates | null): void {
    stopTween();
    layoutHero(coord);
    if (coord) root.position.set(heroTarget.x, heroTarget.y);
  }

  function syncHero(coord: IHexCoordinates | null): void {
    if (!coord || !root.visible || coordinateKey(coord) === lastCoordKey) {
      placeHero(coord);
      return;
    }
    layoutHero(coord);
    void tweenTo(heroTarget.x, heroTarget.y);
  }

  async function playWalk(
    steps: WorldWalk['steps'],
    arrive: (step: WorldWalk['steps'][number]) => void,
  ): Promise<void> {
    for (const step of steps) {
      if (destroyed) return;
      layoutHero(step.coordinates);
      const arrived = await tweenTo(heroTarget.x, heroTarget.y);
      if (!arrived || destroyed) return;
      arrive(step);
    }
  }

  return {
    syncHero,
    placeHero,
    playWalk,
    destroy() {
      destroyed = true;
      stopTween();
      unregister();
      token.destroy();
    },
  };
}
