import type { TestHexCoordinates } from '@framework/test-api';

export function coordinateKey(at: TestHexCoordinates): string {
  return `${at.columnIndex}:${at.rowIndex}`;
}
