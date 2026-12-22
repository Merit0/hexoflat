import { describe, expect, it } from 'vitest';
import type { ExitSide } from '../boards/exits';
import { STATIC_DRAWINGS } from '../content/boards';
import type { LocationKey } from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { coordinateKey, parseCoordinateKey } from '../utils/hex-utils';
import { landingBehindExit, seamArrivalHex } from './hero-placement';

type Crossing = readonly [
  from: LocationKey,
  side: ExitSide,
  connector: string,
  to: LocationKey,
  arrival: string,
  resting: string,
];

const CROSSINGS: readonly Crossing[] = [
  ['silesia', 'N', '8:0', 'silesia-north', '8:15', '8:1'],
  ['silesia', 'W', '0:7', 'silesia-west', '16:7', '1:7'],
  ['silesia', 'E', '17:7', 'silesia-east', '1:7', '16:7'],
  ['silesia', 'W', '0:8', 'silesia-west', '16:8', '1:8'],
  ['silesia', 'E', '17:8', 'silesia-east', '1:8', '16:8'],
  ['silesia', 'W', '0:9', 'silesia-west', '16:9', '1:9'],
  ['silesia', 'E', '17:9', 'silesia-east', '1:9', '16:9'],
  ['silesia', 'S', '8:16', 'silesia-south', '8:1', '8:15'],
  ['silesia-north', 'S', '8:16', 'silesia', '8:1', '8:15'],
  ['silesia-west', 'E', '17:7', 'silesia', '1:7', '16:7'],
  ['silesia-west', 'E', '17:8', 'silesia', '1:8', '16:8'],
  ['silesia-west', 'E', '17:9', 'silesia', '1:9', '16:9'],
  ['silesia-east', 'W', '0:7', 'silesia', '16:7', '1:7'],
  ['silesia-east', 'W', '0:8', 'silesia', '16:8', '1:8'],
  ['silesia-east', 'W', '0:9', 'silesia', '16:9', '1:9'],
  ['silesia-south', 'N', '8:0', 'silesia', '8:15', '8:1'],
];

const boardOf = (key: LocationKey) =>
  MapRegistry.get(key).create({ boardId: 'test', seed: '' }).map;

describe('REQ-BOARD-LAND every catalogue connector lands the hero on a known cell', () => {
  it('REQ-BOARD-LAND-01 the table names every connector of the drawn boards', () => {
    const connectors = STATIC_DRAWINGS.flatMap(({ id }) =>
      boardOf(id as LocationKey)
        .cells.filter(({ mapConnector }) => mapConnector)
        .map(({ coordinates, mapConnector }) => [id, mapConnector, coordinateKey(coordinates)]),
    );

    expect(CROSSINGS.map(([from, side, connector]) => [from, side, connector])).toEqual(connectors);
  });

  it.each(CROSSINGS)(
    'REQ-BOARD-LAND-02 %s %s %s arrives on %s at %s',
    (_from, side, connector, to, arrival) => {
      const landing = seamArrivalHex(boardOf(to), parseCoordinateKey(connector), side);

      expect(landing).toEqual(parseCoordinateKey(arrival));
    },
  );

  it.each(CROSSINGS)(
    'REQ-BOARD-LAND-03 %s %s %s leaves the resting cell behind the connector (to %s, %s, %s)',
    (from, side, connector, _to, _arrival, resting) => {
      const landing = landingBehindExit(boardOf(from), parseCoordinateKey(connector), side);

      expect(landing).toEqual(parseCoordinateKey(resting));
    },
  );
});
