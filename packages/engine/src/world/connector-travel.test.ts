import { expect, it } from 'vitest';
import { leaveNoFreeCell, wholeState } from '../token-interaction/gate-passages-test-setup';
import { runOf } from '../chests/chest-test-setup';
import { parseCoordinateKey } from '../utils/hex-utils';
import { productionGame } from './game-boards-test-setup';
import { heroCellOf } from './hero-presence';
import { createServerWorldWithoutHero, teleportHero } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { withTokensLaidOut } from './token-layout';
import { travelWorld } from './travel';
import type { TravelRun } from './travel-types';

const HERO = 'hero-1';

function onEastConnector() {
  const game = productionGame();
  const open = (key: 'silesia' | 'silesia-east') =>
    withTokensLaidOut(createServerWorldWithoutHero(key, key, 'seed', HERO, NO_GEAR, game), 'DRAWN');
  const silesia = open('silesia');
  const east = open('silesia-east');
  teleportHero(silesia, parseCoordinateKey('17:8'));
  const run: TravelRun = {
    ...runOf(silesia),
    game,
    loadStored: (key) => (key === 'silesia-east' ? east : null),
    loadById: () => null,
    create: () => {
      throw new Error('no new board in this test');
    },
  };
  return { run, silesia, east };
}

it('REQ-PM-027 a board connector gives the same arrival, progress and events', () => {
  const { run, silesia, east } = onEastConnector();

  const outcome = travelWorld(run);

  const presence = {
    locationKey: 'silesia-east',
    mapId: 'silesia-east',
    coordinates: parseCoordinateKey('1:8'),
  };
  expect(outcome).toMatchObject({
    ok: true,
    removed: [],
    effects: [],
    progress: { ...run.progress, presence },
    inventory: run.inventory,
    events: [
      {
        type: 'WORLD_TRAVELLED',
        payload: { heroId: HERO, from: 'silesia', to: 'silesia-east', via: 'exit' },
      },
      { type: 'FOG_REVEALED', payload: { mapId: 'silesia-east', reason: 'arrival' } },
    ],
  });
  expect(heroCellOf(east)).toEqual(presence.coordinates);
  expect(heroCellOf(silesia)).toBeNull();
  expect(silesia.returnHex).toEqual(parseCoordinateKey('16:8'));
});

it('REQ-PM-027 a blocked connector lands the hero on the resting cell of the board', () => {
  const { run, east } = onEastConnector();
  leaveNoFreeCell(east, '9:9');
  east.returnHex = parseCoordinateKey('9:9');

  const outcome = travelWorld(run);

  expect(outcome.ok).toBe(true);
  expect(heroCellOf(east)).toEqual(parseCoordinateKey('9:9'));
});

it('REQ-PM-021 REQ-PM-022 a connector to a full board answers NO_ARRIVAL', () => {
  const { run, east } = onEastConnector();
  leaveNoFreeCell(east);
  const before = wholeState(run, east);

  const outcome = travelWorld(run);

  expect(outcome).toEqual({ ok: false, code: 'NO_ARRIVAL', events: [], effects: [] });
  expect(wholeState(run, east)).toEqual(before);
});
