import { describe, expect, it } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { DELVE_PROFILES } from '../content/delves';
import { walledForBoardWalk } from '../content/squad-keys';
import { findEntryHex } from '../world/hero-placement';
import { coordinateKey, getHexNeighbors, hexDistance } from '../utils/hex-utils';
import { buildStaticBoard } from './build-static-board';
import { isTerrainPassable } from './terrain';

const STEPS_OF_THE_FIRST_ENTRANCE = 0;

const { map } = buildStaticBoard(SILESIA_BOARD);
const gate = map.tiles.find((tile) => tile.hexobject?.hexobjectKey === 'camping-entrance')!;
const open = new Set(
  map.tiles
    .filter(({ terrain }) => isTerrainPassable(terrain))
    .filter(({ hexobject }) => !hexobject || !walledForBoardWalk(hexobject.hexobjectKey))
    .map(({ coordinates }) => coordinateKey(coordinates)),
);

const entrances = map.tiles.flatMap(({ coordinates, hexobject }) =>
  hexobject?.hexobjectKey === 'cave-entrance' &&
  hexobject.groupType === EHexobjectGroup.CONSTRUCTION
    ? [{ coordinates, profileId: hexobject.construction.delveProfileId }]
    : [],
);

const at = (profileId: string) => entrances.find((entry) => entry.profileId === profileId)!;

function stepsFromGate(to: { columnIndex: number; rowIndex: number }): number | null {
  const goals = new Set(getHexNeighbors(to).map(coordinateKey));
  const seen = new Set<string>();
  let frontier = getHexNeighbors(gate.coordinates).filter((hex) => open.has(coordinateKey(hex)));
  for (let steps = 0; frontier.length; steps += 1) {
    if (frontier.some((hex) => goals.has(coordinateKey(hex)))) return steps;
    frontier.forEach((hex) => seen.add(coordinateKey(hex)));
    frontier = frontier
      .flatMap((hex) => getHexNeighbors(hex))
      .filter((hex) => open.has(coordinateKey(hex)) && !seen.has(coordinateKey(hex)));
  }
  return null;
}

describe('silesia cave entrances', () => {
  it('has one entrance per profile, at the drawn hexes', () => {
    expect(at('silesia-cave-north').coordinates).toEqual({ columnIndex: 10, rowIndex: 3 });
    expect(at('silesia-cave-west').coordinates).toEqual({ columnIndex: 8, rowIndex: 6 });
    expect(at('silesia-cave-south').coordinates).toEqual({ columnIndex: 10, rowIndex: 7 });
    expect(entrances).toHaveLength(DELVE_PROFILES.length);
  });

  it.each(DELVE_PROFILES.map(({ id }) => id))(
    'REQ-BOARD-008 %s is at most as many steps from the camping gate as the first cave entrance',
    (id) => {
      const steps = stepsFromGate(at(id).coordinates);
      expect(steps).not.toBeNull();
      expect(steps).toBeLessThanOrEqual(STEPS_OF_THE_FIRST_ENTRANCE);
    },
  );

  it('stands on different sides of the camping gate', () => {
    for (const a of entrances) {
      for (const b of entrances) {
        if (a !== b) expect(hexDistance(a.coordinates, b.coordinates)).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('leaves every hex around the camping gate free', () => {
    for (const hex of getHexNeighbors(gate.coordinates)) {
      expect(open.has(coordinateKey(hex)), coordinateKey(hex)).toBe(true);
    }
  });

  it('a hero who leaves the shared cave still comes back beside the first entrance', () => {
    const arrival = findEntryHex(map, 'silesia', () => 0, 'cave')!;
    expect(hexDistance(arrival, at('silesia-cave-north').coordinates)).toBe(1);
  });
});
