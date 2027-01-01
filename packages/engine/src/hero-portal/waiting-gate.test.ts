import { describe, expect, it } from 'vitest';
import { parseCoordinateKey } from '../utils/hex-utils';
import { kindsOn } from '../world/drawn-token-test-setup';
import { heroCellOf } from '../world/hero-presence';
import { teleportHero } from '../world/hero-presence-test-setup';
import { storedBoardOf } from '../world/saved-board-test-setup';
import { tokensOnBoard } from '../world/token-commands';
import type { TravelRun } from '../world/travel-types';
import {
  boardIn,
  CAMP_GATE,
  CAVE_GATE,
  heroBesideReplacement,
  reloaded,
  throughHomelandGate,
  throughPair,
  withPairExpired,
  withPairOnGateCell,
  withPortals,
  withReplacementTaken,
} from './waiting-gate-test-setup';

const PAIR = 'hero-portal-endpoint';
const silesiaIn = (run: TravelRun) => boardIn(run, 'silesia');
const changesOf = (run: TravelRun, kind: string) =>
  storedBoardOf(silesiaIn(run))
    .drawnChanges.filter(({ hexobjectKey }) => hexobjectKey === kind)
    .map(({ change }) => change);

describe('a drawn gate waits for its cell', () => {
  it('REQ-PM-039 the command that closes the pair lays the gate', () => {
    const inCamp = reloaded(throughPair(withPairOnGateCell(CAMP_GATE)));

    const closed = withPairExpired(inCamp);

    expect(kindsOn(silesiaIn(closed), CAMP_GATE.cell)).toEqual([CAMP_GATE.gate]);
    expect(changesOf(closed, CAMP_GATE.gate)).toEqual([]);
  });

  it('REQ-PM-039 the hero leaves the camp through the normal gate after the pair closes', () => {
    const inCamp = reloaded(throughPair(withPairOnGateCell(CAMP_GATE)));
    const closed = reloaded(withPairExpired(inCamp));

    const home = throughHomelandGate(closed);

    expect(home.world.locationKey).toBe('silesia');
    expect(kindsOn(home.world, CAMP_GATE.cell)).toEqual([CAMP_GATE.gate]);
  });

  it('REQ-PM-039 a gate that waits in a save is laid when the board loads', () => {
    const closedWithPortalsOff = withPairExpired(withPortals(withPairOnGateCell(CAMP_GATE), 'OFF'));

    const on = withPortals(reloaded(closedWithPortalsOff), 'ON');

    expect(kindsOn(on.world, CAMP_GATE.cell)).toEqual([CAMP_GATE.gate]);
  });

  it('REQ-PM-040 the gate waits under the pair and no token id is duplicated', () => {
    const run = reloaded(withPairOnGateCell(CAMP_GATE));

    const ids = ['camping', 'silesia'].flatMap((key) =>
      tokensOnBoard(boardIn(run, key as 'camping' | 'silesia').map).map(({ id }) => id),
    );

    expect(kindsOn(run.world, CAMP_GATE.cell)).toEqual([PAIR]);
    expect(changesOf(run, CAMP_GATE.gate)).toEqual(['DEFERRED']);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('REQ-PM-040 the pair leads to the camp and back, and the way back lays the gate', () => {
    const inCamp = reloaded(throughPair(withPairOnGateCell(CAMP_GATE)));

    const back = throughPair(inCamp);

    expect(inCamp.world.locationKey).toBe('camping');
    expect(back.world.locationKey).toBe('silesia');
    expect(back.progress.heroPortal).toBeUndefined();
    expect(kindsOn(back.world, CAMP_GATE.cell)).toEqual([CAMP_GATE.gate]);
  });

  it('REQ-PM-035 the gate waits while the hero stands on its cell', () => {
    const run = withReplacementTaken(CAMP_GATE);
    teleportHero(run.world, parseCoordinateKey(CAMP_GATE.cell));

    const on = reloaded(withPortals(run, 'ON'));

    expect(heroCellOf(on.world)).toEqual(parseCoordinateKey(CAMP_GATE.cell));
    expect(kindsOn(on.world, CAMP_GATE.cell)).toEqual(['hero']);
    expect(changesOf(on, CAMP_GATE.gate)).toEqual(['DEFERRED']);
  });

  it('REQ-PM-035 the gate is laid after the hero leaves its cell', () => {
    const run = withReplacementTaken(CAMP_GATE);
    teleportHero(run.world, parseCoordinateKey(CAMP_GATE.cell));
    const on = withPortals(run, 'ON');
    teleportHero(on.world, parseCoordinateKey(CAMP_GATE.beside));

    const left = reloaded(on);

    expect(heroCellOf(left.world)).toEqual(parseCoordinateKey(CAMP_GATE.beside));
    expect(kindsOn(left.world, CAMP_GATE.cell)).toEqual([CAMP_GATE.gate]);
  });

  it('REQ-PM-036 a gate replaced by a boulder waits under the pair', () => {
    const run = reloaded(withPairOnGateCell(CAVE_GATE));

    expect(kindsOn(run.world, CAVE_GATE.cell)).toEqual([PAIR]);
    expect(changesOf(run, CAVE_GATE.gate)).toEqual(['DEFERRED']);
  });

  it('REQ-PM-036 a gate replaced by a boulder is laid when the pair closes', () => {
    const closed = withPairExpired(withPairOnGateCell(CAVE_GATE));

    expect(kindsOn(closed.world, CAVE_GATE.cell)).toEqual([CAVE_GATE.gate]);
    expect(kindsOn(reloaded(closed).world, CAVE_GATE.cell)).toEqual([CAVE_GATE.gate]);
  });

  it.each([
    { name: 'the camp gate with a free cell', spot: CAMP_GATE, play: withReplacementTaken },
    { name: 'the cave entrance with a free cell', spot: CAVE_GATE, play: withReplacementTaken },
    { name: 'the camp gate with its tree', spot: CAMP_GATE, play: heroBesideReplacement },
    { name: 'the cave entrance with its boulder', spot: CAVE_GATE, play: heroBesideReplacement },
  ])('REQ-PM-038 portals ON lays $name', ({ spot, play }) => {
    const on = withPortals(play(spot), 'ON');

    expect(kindsOn(on.world, spot.cell)).toEqual([spot.gate]);
    expect(changesOf(on, spot.gate)).toEqual([]);
  });
});
