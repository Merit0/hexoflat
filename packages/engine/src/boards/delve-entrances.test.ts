import { describe, expect, it } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { DELVE_PROFILES } from '../content/delves';
import { walledForBoardWalk } from '../content/squad-keys';
import { coordinateKey, getHexNeighbors, hexDistance } from '../utils/hex-utils';
import { buildStaticBoard } from './build-static-board';
import { isTerrainPassable } from './terrain';
import { testGame } from '../world/game-boards-test-setup';
import { tokenOn } from '../world/token-commands';

const STEPS_OF_THE_FIRST_ENTRANCE = 0;

const { map } = buildStaticBoard(SILESIA_BOARD, undefined, testGame());
const gate = map.cells.find((tile) => tokenOn(map, tile)?.hexobjectKey === 'camping-entrance')!;
const open = new Set(
  map.cells
    .filter(({ terrain }) => isTerrainPassable(terrain))
    .filter((tile) => {
      const hexobject = tokenOn(map, tile);
      return !hexobject || !walledForBoardWalk(hexobject.hexobjectKey);
    })
    .map(({ coordinates }) => coordinateKey(coordinates)),
);

const entrances = map.cells.flatMap((tile) => {
  const hexobject = tokenOn(map, tile);
  return hexobject?.hexobjectKey === 'cave-entrance' &&
    hexobject.groupType === EHexobjectGroup.CONSTRUCTION
    ? [{ coordinates: tile.coordinates, profileId: hexobject.construction.delveProfileId }]
    : [];
});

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
    expect(drawnDelveEntrances()).toEqual([
      {
        locationKey: 'silesia',
        hex: { columnIndex: 10, rowIndex: 3 },
        profileId: 'silesia-cave-north',
      },
      {
        locationKey: 'silesia-north',
        hex: { columnIndex: 13, rowIndex: 11 },
        profileId: 'silesia-cave-west',
      },
      {
        locationKey: 'silesia-south',
        hex: { columnIndex: 11, rowIndex: 3 },
        profileId: 'silesia-cave-south',
      },
    ]);
    expect(drawnDelveEntrances()).toHaveLength(DELVE_PROFILES.length);
  });

  it.each(entrances)(
    'REQ-BOARD-008 $profileId is at most as many steps from the camping gate as the first cave entrance',
    ({ coordinates }) => {
      const steps = stepsFromGate(coordinates);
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

  it.skip('leaves every hex around the camping gate free @needs-tokens:drawn', () => {
    for (const hex of getHexNeighbors(gate.coordinates)) {
      expect(open.has(coordinateKey(hex)), coordinateKey(hex)).toBe(true);
    }
  });
});
