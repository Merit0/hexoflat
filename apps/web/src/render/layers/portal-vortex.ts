import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { Sprite, Ticker } from 'pixi.js';
import { getTexture, onTextureReady } from '@/render/texture-cache';
import { subscribeTicker } from '@/render/ticker-subscription';
import { HEX_WORLD_SIZE } from '@/render/board-camera';
import { easeOutCubic, runTween } from '@/render/tween';
import type { HexToken } from '@/render/hex-token';
import { VORTEX_PORTAL_KINDS, type VortexPortalKind } from '@/services/world/portal-animation';

const VORTEX_OF: Record<VortexPortalKind, string> = {
  [HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT]:
    '/hex-assets/hex-constructs/hero-portal/portal-runes-vortex.png',
  [HEXOBJECT_KEYS.HEAVEN_PORTAL]:
    '/hex-assets/hex-constructs/heaven/heaven-portal/heaven-portal-vortex.png',
};
const { w, h } = HEX_WORLD_SIZE;

export type PortalVortex = ReturnType<typeof createVortex>;

export function attachVortex(kind: string, token: HexToken): PortalVortex | undefined {
  const portal = VORTEX_PORTAL_KINDS.find((known) => known === kind);
  return portal ? createVortex(VORTEX_OF[portal], token) : undefined;
}

function createVortex(path: string, { body }: HexToken) {
  const frame = body.children[0];
  const sprite = new Sprite();
  sprite.anchor.set(0.5);
  sprite.position.set(w / 2, h / 2);
  body.addChildAt(sprite, 0);
  function load() {
    sprite.texture = getTexture(path);
    const size = Math.max(w, h);
    sprite.width = size;
    sprite.height = size;
  }
  load();
  const ready = onTextureReady(path, load);
  const stop = subscribeTicker(
    Ticker.shared,
    () => {
      const now = performance.now();
      sprite.rotation = (now * Math.PI) / 4000;
      sprite.alpha = 0.925 + 0.075 * Math.sin((now * Math.PI) / 1000);
    },
    { source: 'portal-vortex' },
  );
  const opening = runTween(500, (t) => body.scale.set(easeOutCubic(t)));
  body.scale.set(0);
  let fading: ReturnType<typeof runTween> | undefined;
  return {
    fadeOut(finish: () => void) {
      opening.cancel();
      body.scale.set(1);
      const scale = sprite.scale.x;
      fading = runTween(350, (t) => {
        sprite.scale.set(scale * (1 - t));
        frame.alpha = 1 - t;
      });
      void fading.done.then(finish);
    },
    destroy() {
      opening.cancel();
      fading?.cancel();
      stop();
      ready();
    },
  };
}
