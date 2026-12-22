import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';

export type RevealReason = 'drawing' | 'save' | 'arrival' | 'step';

interface Reveal {
  readonly reason: RevealReason;
  readonly cells: readonly IHexCoordinates[];
}

export class BoardExplorer {
  private readonly explored = new Set<string>();
  private readonly history: Reveal[] = [];

  get revealCount(): number {
    return this.history.length;
  }

  isExplored(at: IHexCoordinates): boolean {
    return this.explored.has(coordinateKey(at));
  }

  exploredKeys(): string[] {
    return [...this.explored];
  }

  reveal(cells: readonly IHexCoordinates[], reason: RevealReason): void {
    const fresh = cells.filter((at) => !this.isExplored(at));
    if (!fresh.length) return;
    for (const at of fresh) this.explored.add(coordinateKey(at));
    this.history.push({ reason, cells: fresh.map((at) => ({ ...at })) });
  }

  revealsSince(revealCount: number): readonly Reveal[] {
    return this.history.slice(revealCount);
  }

  cellsSince(revealCount: number): readonly IHexCoordinates[] {
    return this.revealsSince(revealCount).flatMap(({ cells }) => cells);
  }
}
