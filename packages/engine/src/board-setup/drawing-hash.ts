import { sha256Hex } from '../utils/hash/sha256';

export function hashStaticDrawing(drawing: object): string {
  const layout: { fog?: unknown } = { ...drawing };
  delete layout.fog;
  return sha256Hex(JSON.stringify(layout));
}
