import { afterEach, describe, expect, it, vi } from 'vitest';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { HERO, SEED } from './delve-world-test-setup';
import {
  die,
  portalBack,
  scrollOut,
  surfaceTable,
  throughGate,
  visitTable,
} from './journey-matrix-test-setup';
import { NoArrivalError, presenceOn, type ArrivalStep } from './board-arrival';
import { createServerWorld } from './open-board';
import { leaveLostLevel } from './respawn-world';
import { testGame } from './game-boards-test-setup';
import { standTestHeroBack, teleportHero } from './hero-presence-test-setup';

const placement = vi.hoisted(() => ({ lost: false }));

vi.mock('./hero-placement', async (importOriginal) => {
  const real = await importOriginal<typeof import('./hero-placement')>();
  return {
    ...real,
    findEntryHex: (...args: Parameters<typeof real.findEntryHex>) =>
      placement.lost ? null : real.findEntryHex(...args),
  };
});

afterEach(() => {
  placement.lost = false;
});

function thrownBy(act: () => unknown): unknown {
  try {
    act();
  } catch (error) {
    return error;
  }
  return null;
}

function expectNoArrival(act: () => unknown, step: ArrivalStep): void {
  const error = thrownBy(act);
  expect(error).toBeInstanceOf(NoArrivalError);
  expect(error).toMatchObject({ code: 'NO_ARRIVAL', step });
}

function campOf(table: ReturnType<typeof surfaceTable>) {
  return table.run.loadStored('camping')!;
}

describe('REQ-JR-04 no step places the hero at (0,0) when it finds no cell', () => {
  it('REQ-JR-04 a new static board without an entry cell fails with NO_ARRIVAL', () => {
    placement.lost = true;
    expectNoArrival(
      () => createServerWorld('camping', 'camp-x', SEED, HERO, NO_GEAR, testGame()),
      'BOARD_ENTRY',
    );
  });

  it('REQ-JR-04 a new recipe board without an entry cell fails with NO_ARRIVAL', () => {
    placement.lost = true;
    expectNoArrival(
      () => createServerWorld('cave', 'cave-x', SEED, HERO, NO_GEAR, testGame()),
      'BOARD_ENTRY',
    );
  });

  it('REQ-JR-04 travel to a board without an arrival cell fails with NO_ARRIVAL', () => {
    const table = surfaceTable();
    teleportHero(campOf(table), null);
    placement.lost = true;
    expectNoArrival(
      () => throughGate(table, 'gate silesia > camp', HEXOBJECT_KEYS.CAMPING_ENTRANCE),
      'TRAVEL',
    );
  });

  it('REQ-JR-04 a portal back to a level without a held cell fails with NO_ARRIVAL', () => {
    const table = visitTable();
    throughGate(table, 'descend fresh 0 > 1', HEXOBJECT_KEYS.DELVE_DESCENT);
    const { mapId } = table.run.world;
    scrollOut(table, 'scroll level 1 > camp');
    teleportHero(table.run.loadById(mapId)!, null);
    expectNoArrival(() => portalBack(table, 'portal camp > level 1'), 'PORTAL');
  });

  it('REQ-JR-04 respawn in a camp without a held cell fails with NO_ARRIVAL', () => {
    const table = surfaceTable();
    teleportHero(campOf(table), null);
    expectNoArrival(() => die(table, 'death silesia > camp'), 'RESPAWN');
  });

  it('REQ-JR-04 leaving a lost level for a camp without a held cell fails with NO_ARRIVAL', () => {
    const table = surfaceTable();
    const camp = campOf(table);
    teleportHero(camp, null);
    expectNoArrival(
      () => leaveLostLevel(table.run.progress, camp, table.run.inventory),
      'LOST_LEVEL',
    );
  });

  it('REQ-JR-04 presence on a board without a held cell fails with NO_ARRIVAL', () => {
    const camp = campOf(surfaceTable());
    expectNoArrival(() => presenceOn({ ...camp, heroCoordinates: null }), 'PRESENCE');
    standTestHeroBack(camp);
    expect(presenceOn(camp)).toEqual({
      locationKey: 'camping',
      mapId: camp.mapId,
      coordinates: camp.heroCoordinates,
    });
  });
});
