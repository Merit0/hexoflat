import { describe, expect, it } from 'vitest';
import { WORLD_COMMAND_SCHEMAS } from '../aggregates/world-player-commands';
import { hexDistance, parseCoordinateKey } from '../utils/hex-utils';
import { FREE, idsAt } from '../world/drawn-token-test-setup';
import { heroCellOf } from '../world/hero-presence';
import { teleportHero } from '../world/hero-presence-test-setup';
import { tokenCellOf, tokenOnBoard } from '../world/token-commands';
import {
  leaveNoFreeCell,
  pass,
  PASSAGE_NAMES,
  PASSAGES,
  runAfter,
  wholeState,
  withFullHands,
} from './gate-passages-test-setup';
import { arrived, consumedIn, goHome, goInside, minedCave } from './secret-cave-test-setup';

it('REQ-PM-018 WORLD_ACTION does not accept ENTER', () => {
  const action = (actionType: string) =>
    WORLD_COMMAND_SCHEMAS.WORLD_ACTION.safeParse({
      type: 'WORLD_ACTION',
      payload: {
        heroId: 'hero-1',
        expectedMapId: 'silesia',
        coordinates: parseCoordinateKey('9:5'),
        actionType,
        toolKey: 'hand',
      },
    }).success;

  expect(action('OPEN')).toBe(true);
  expect(action('ENTER')).toBe(false);
});

describe('REQ-PM-019 both hands occupied', () => {
  it.each(PASSAGE_NAMES)('REQ-PM-019 ENTER on %s is refused and changes nothing', (name) => {
    const { run, destination, ...target } = PASSAGES[name]();
    const loaded = withFullHands(run);
    const before = wholeState(loaded, destination);

    const outcome = pass({ run: loaded, ...target });

    expect(outcome).toMatchObject({ ok: false, code: 'INVALID_ACTION' });
    expect(wholeState(loaded, destination)).toEqual(before);
  });
});

describe('REQ-PM-020 a free hand', () => {
  it.each(PASSAGE_NAMES)('REQ-PM-020 ENTER on %s moves the hero to its board', (name) => {
    const { destination, ...passage } = PASSAGES[name]();

    const arrival = arrived(pass(passage));

    expect(arrival.destination).toBe(destination);
    expect(heroCellOf(passage.run.world)).toBeNull();
    expect(arrival.progress.presence).toEqual({
      locationKey: destination.locationKey,
      mapId: destination.map.id,
      coordinates: heroCellOf(destination),
    });
  });
});

describe('REQ-PM-021 REQ-PM-022 no free arrival cell', () => {
  it.each(PASSAGE_NAMES)('REQ-PM-021 REQ-PM-022 %s answers NO_ARRIVAL', (name) => {
    const { destination, ...passage } = PASSAGES[name]();
    leaveNoFreeCell(destination);
    const before = wholeState(passage.run, destination);

    const outcome = pass(passage);

    expect(outcome).toEqual({ ok: false, code: 'NO_ARRIVAL', events: [], effects: [] });
    expect(wholeState(passage.run, destination)).toEqual(before);
  });
});

it('REQ-PM-024 the return from a secret cave removes only its origin token', () => {
  const { world, ids, top, mined } = minedCave(5);
  const lower = ids.slice(0, -1);
  const kept = lower.map((id) => structuredClone(tokenOnBoard(world.map, id)));
  const { run } = goInside(world, top, mined.progress);

  const home = arrived(goHome(run));

  expect(consumedIn(home)).toMatchObject([{ payload: { tokenId: top } }]);
  expect(idsAt(world, FREE)).toEqual(lower);
  expect(lower.map((id) => tokenOnBoard(world.map, id))).toEqual(kept);
});

it('REQ-PM-025 an ordinary cave entrance stays and opens again', () => {
  const { destination: silesia, ...exit } = PASSAGES['the cave exit']();
  const entranceId = `${silesia.map.id}:10:3`;
  const before = structuredClone(tokenOnBoard(silesia.map, entranceId));

  const home = arrived(pass(exit));

  expect(tokenOnBoard(silesia.map, entranceId)).toEqual(before);
  teleportHero(silesia, parseCoordinateKey('11:3'));
  const again = arrived(
    pass({ run: runAfter(exit.run, home), targetId: entranceId, toolId: exit.toolId }),
  );
  expect(again.destination.locationKey).toBe('cave');
});

describe('REQ-PM-026 the pair of the hero portal', () => {
  it('REQ-PM-026 the way to the camp keeps both portals', () => {
    const { destination: camp, ...passage } = PASSAGES['the hero portal to the camp']();
    const pair = passage.run.progress.heroPortal!;

    const arrival = arrived(pass(passage));

    expect(arrival.progress.heroPortal).toEqual(pair);
    expect(tokenOnBoard(passage.run.world.map, pair.origin.tokenId)).not.toBeNull();
    const endpoint = tokenCellOf(camp.map, pair.camp.tokenId)!.coordinates;
    expect(hexDistance(heroCellOf(camp)!, endpoint)).toBe(1);
  });

  it('REQ-PM-026 the way back removes both portals', () => {
    const { destination: silesia, ...passage } = PASSAGES['the hero portal back']();
    const pair = passage.run.progress.heroPortal!;

    const arrival = arrived(pass(passage));

    expect(arrival.progress.heroPortal).toBeUndefined();
    expect(arrival.events.map(({ type }) => type)).toContain('HERO_PORTALS_REMOVED');
    expect(tokenOnBoard(passage.run.world.map, pair.camp.tokenId)).toBeNull();
    expect(tokenOnBoard(silesia.map, pair.origin.tokenId)).toBeNull();
  });
});
