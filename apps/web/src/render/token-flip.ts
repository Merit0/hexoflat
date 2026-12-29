import { Container, Graphics } from 'pixi.js';
import { HEX_WORLD_SIZE } from '@/render/board-camera';
import { buildHexPolygon } from '@/render/hex-geometry';
import type { HexToken } from '@/render/hex-token';
import { easeOutCubic, runTween, type Tween } from '@/render/tween';

export const FLIP_DURATION_MS = 850;

const { w, h } = HEX_WORLD_SIZE;
const THICKNESS = h * 0.1;
const LIFT = h * 0.16;
const LIFT_ZOOM = 0.12;
const RISE_END = 0.22;
const TURN_START = 0.12;
const TURN_END = 0.74;
const FALL_START = 0.64;
const FALL_END = 0.86;
const BOUNCE_HEIGHT = 0.14;
const EDGE_SHADE = 0.3;
const RIM_COLOR = 0x5b4732;
const RIM_LINE_COLOR = 0x241b12;
const SHADOW_ALPHA = 0.16;
const SHADOW_SPREADS = [1.08, 1, 0.92];

export interface FlipPose {
  height: number;
  turn: number;
  bodyAlpha: number;
  isBackShown: boolean;
}

const span = (progress: number, from: number, to: number) =>
  Math.min(1, Math.max(0, (progress - from) / (to - from)));

function heightAt(progress: number): number {
  if (progress < FALL_START) return easeOutCubic(span(progress, 0, RISE_END));
  if (progress < FALL_END) return 1 - span(progress, FALL_START, FALL_END) ** 2;
  return BOUNCE_HEIGHT * Math.max(0, Math.sin(Math.PI * span(progress, FALL_END, 1)));
}

export function flipPose(progress: number): FlipPose {
  const turn = (1 - Math.cos(Math.PI * span(progress, TURN_START, TURN_END))) / 2;
  return {
    height: progress >= 1 ? 0 : heightAt(progress),
    turn,
    bodyAlpha: Math.min(span(progress, 0, TURN_START), 1 - span(progress, TURN_END, 1)),
    isBackShown: turn >= 0.5,
  };
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function shadeOf(depth: number): number {
  const channel = Math.round(255 * (1 - EDGE_SHADE * depth));
  return (channel << 16) | (channel << 8) | channel;
}

function faceOf(token: HexToken): Container {
  const face = new Container();
  token.root.position.set(-w / 2, -h / 2);
  face.addChild(token.root);
  return face;
}

function createShadow(): Graphics {
  const shadow = new Graphics();
  for (const spread of SHADOW_SPREADS) {
    const points = buildHexPolygon(w * spread, h * spread).points.map((value, index) =>
      index % 2 ? value - (h * spread) / 2 : value - (w * spread) / 2,
    );
    shadow.poly(points).fill({ color: 0x000000, alpha: SHADOW_ALPHA });
  }
  return shadow;
}

function drawRim(rim: Graphics, halfWidth: number, halfHeight: number, thickness: number): void {
  rim.clear();
  const near = thickness / 2;
  rim
    .poly([
      -near,
      -halfHeight,
      near,
      -halfHeight,
      halfWidth + near,
      -halfHeight / 2,
      halfWidth + near,
      halfHeight / 2,
      near,
      halfHeight,
      -near,
      halfHeight,
      -halfWidth - near,
      halfHeight / 2,
      -halfWidth - near,
      -halfHeight / 2,
    ])
    .fill(RIM_COLOR)
    .stroke({ color: RIM_LINE_COLOR, width: 1, alignment: 1 });
}

export interface TokenFlip {
  root: Container;
  done: Promise<void>;
  cancel(): void;
}

export function createTokenFlip(
  front: HexToken,
  back: HexToken,
  backReady: Promise<unknown>,
): TokenFlip {
  const root = new Container();
  const shadow = createShadow();
  const piece = new Container();
  const rim = new Graphics();
  const frontFace = faceOf(front);
  const backFace = faceOf(back);
  piece.addChild(rim, frontFace, backFace);
  root.addChild(shadow, piece);

  function draw(progress: number): void {
    const { height, turn, bodyAlpha, isBackShown } = flipPose(progress);
    const depth = Math.sin(Math.PI * turn);
    const squash = Math.abs(Math.cos(Math.PI * turn));
    const size = front.faceScale + (back.faceScale - front.faceScale) * turn;
    const thickness = THICKNESS * depth;
    const zoom = 1 + LIFT_ZOOM * height;

    piece.position.set(0, -LIFT * height);
    piece.scale.set(zoom);
    drawRim(rim, (w / 2) * squash * size, (h / 2) * size, thickness);
    rim.alpha = bodyAlpha;

    frontFace.visible = !isBackShown;
    backFace.visible = isBackShown;
    const [face, token] = isBackShown ? [backFace, back] : [frontFace, front];
    const fit = size / token.faceScale;
    face.scale.set(Math.max(squash, 0.001) * fit, fit);
    face.position.x = (isBackShown ? -thickness : thickness) / 2;
    face.tint = shadeOf(depth);

    shadow.visible = height > 0;
    shadow.alpha = Math.min(1, height * 2);
    shadow.position.set(LIFT * 0.3 * height, LIFT * 0.6 * height);
    shadow.scale.set(size * squash + thickness / w, size);
  }

  let tween: Tween | null = null;
  let isOver = false;
  let finish: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    finish = () => {
      isOver = true;
      resolve();
    };
  });

  draw(0);
  void backReady.then(async () => {
    if (isOver) return;
    tween = runTween(FLIP_DURATION_MS, draw);
    await tween.done;
    finish();
  });

  return {
    root,
    done,
    cancel() {
      finish();
      tween?.cancel();
    },
  };
}
