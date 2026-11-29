import { Container, Text } from 'pixi.js';
import type { SecretPathNumber } from '@hexoflat/engine/map/models/hex-tile-model';

export function syncSecretPathNumber(
  root: Container,
  previous: Text | null,
  number: SecretPathNumber | undefined,
  { w, h }: { w: number; h: number },
): Text | null {
  if (!number) {
    previous?.destroy();
    return null;
  }
  const label =
    previous ??
    new Text({
      style: {
        fontFamily: 'sans-serif',
        fontSize: 36,
        fontWeight: 'bold',
        stroke: { color: 0x181519, width: 5 },
      },
    });
  if (!previous) root.addChild(label);
  label.anchor.set(0.5);
  label.position.set(w / 2, h / 2);
  label.text = String(number.value);
  label.style.fill = number.hint ? 0xffd675 : 0xffffff;
  return label;
}
