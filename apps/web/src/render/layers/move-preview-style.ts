import { buildHexPolygon } from '@/render/hex-geometry';

export interface MovePreviewStyle {
  color: number;
  fillAlpha: number;
  dashed: boolean;
}

const REACHABLE = 0x67ff9d;
const UNREACHABLE = 0xff6c6c;
const FILL_ALPHA = 0.16;
const DASHES_PER_SIDE = 4;

export function movePreviewStyle(preview: {
  reachable: boolean;
  effort: boolean;
}): MovePreviewStyle {
  return {
    color: preview.reachable ? REACHABLE : UNREACHABLE,
    fillAlpha: FILL_ALPHA,
    dashed: preview.reachable && preview.effort,
  };
}

export interface Dash {
  from: { x: number; y: number };
  to: { x: number; y: number };
}

export function dashedHexOutline(w: number, h: number): Dash[] {
  const { points } = buildHexPolygon(w, h);
  const corners = Array.from({ length: points.length / 2 }, (_, i) => ({
    x: points[i * 2],
    y: points[i * 2 + 1],
  }));
  return corners.flatMap((start, i) => {
    const end = corners[(i + 1) % corners.length];
    const along = (part: number) => ({
      x: start.x + (end.x - start.x) * part,
      y: start.y + (end.y - start.y) * part,
    });
    return Array.from({ length: DASHES_PER_SIDE }, (_, dash) => ({
      from: along((dash + 0.25) / DASHES_PER_SIDE),
      to: along((dash + 0.75) / DASHES_PER_SIDE),
    }));
  });
}
