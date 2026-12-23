import { coordinateKey } from '../utils/hex-utils';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';

export interface TraceEntry {
  stage: string;
  pieceId: string;
  note?: string;
}

export class BoardTrace {
  private readonly byCell = new Map<string, TraceEntry[]>();

  record(coord: IHexCoordinates, entry: TraceEntry): void {
    const key = coordinateKey(coord);
    const entries = this.byCell.get(key);
    if (entries) entries.push(entry);
    else this.byCell.set(key, [entry]);
  }

  entriesAt(coord: IHexCoordinates): readonly TraceEntry[] {
    return this.byCell.get(coordinateKey(coord)) ?? [];
  }

  get cellCount(): number {
    return this.byCell.size;
  }
}
