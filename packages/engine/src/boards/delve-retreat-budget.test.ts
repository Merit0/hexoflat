import { describe, expect, it } from 'vitest';
import { getMeta } from '../content/content-accessors';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { EHexActionType } from '../enums/hex-action-type';
import { buildTileIndex, getTraversableNeighbors } from '../hero-movement/movement-grid';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { buildStaticBoard } from './build-static-board';

const { CAMPING_ENTRANCE, HOMELAND_GATE, CAVE_ENTRANCE, CAVE_EXIT } = HEXOBJECT_KEYS;
const { map } = buildStaticBoard(SILESIA_BOARD);
for (const tile of map.tiles) tile.isRevealed = true;
const tiles = buildTileIndex(map);
const campGate = map.tiles.find(({ hexobject }) => hexobject?.hexobjectKey === CAMPING_ENTRANCE)!;

function stepsToGate(start: IHexCoordinates, gate: IHexCoordinates): number {
  const targets = new Set(getHexNeighbors(gate).map(coordinateKey));
  const seen = new Set([coordinateKey(start)]);
  const queue = [{ at: start, distance: 0 }];
  for (const { at, distance } of queue) {
    if (targets.has(coordinateKey(at))) return distance;
    for (const tile of getTraversableNeighbors(tiles, at)) {
      const key = coordinateKey(tile.coordinates);
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push({ at: tile.coordinates, distance: distance + 1 });
    }
  }
  return Infinity;
}

describe('REQ-DELVE-019 the novice can visit every entrance and retreat', () => {
  it.each(drawnDelveEntrances('silesia'))(
    '$profileId round trip costs at most 50 Will',
    ({ hex }) => {
      const gateCosts = [HOMELAND_GATE, CAVE_ENTRANCE, CAVE_EXIT, CAMPING_ENTRANCE].reduce(
        (cost, key) => cost + (getMeta(key).actions?.[EHexActionType.ENTER]?.willCost ?? 0),
        0,
      );
      const starts = getTraversableNeighbors(tiles, campGate.coordinates);
      const returns = getTraversableNeighbors(tiles, hex);
      expect(starts).not.toHaveLength(0);
      expect(returns).not.toHaveLength(0);
      const out = Math.max(...starts.map(({ coordinates }) => stepsToGate(coordinates, hex)));
      const back = Math.max(
        ...returns.map(({ coordinates }) => stepsToGate(coordinates, campGate.coordinates)),
      );
      expect(out + back + gateCosts).toBeLessThanOrEqual(50);
    },
  );
});
