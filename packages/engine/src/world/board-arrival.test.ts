import { heroCellOf } from './hero-presence';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { NO_GEAR } from './hero-sight-test-setup';
import { HERO, SEED } from './delve-world-test-setup';
import { surfaceTable, throughGate } from './journey-matrix-test-setup';
import { NoArrivalError, presenceOn, type ArrivalStep } from './board-arrival';
import { placeNewTestToken, testGame } from './game-boards-test-setup';
import { getHexNeighbors } from '../utils/hex-utils';
import { createServerWorld, takeHeroAway, teleportHero } from './hero-presence-test-setup';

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
    const silesia = table.run.world;
    const cave = createServerWorld('cave', 'cave-1', SEED, HERO, NO_GEAR, table.run.game);
    silesia.returnHex = null;
    table.run = { ...table.run, world: cave };
    const { map } = cave;
    const beside = getHexNeighbors(heroCellOf(table.run.world)!).find(
      (at) => map.tileAt(at)?.cellType === 'ground',
    )!;
    placeNewTestToken(map, map.tileAt(beside)!, HEXOBJECT_KEYS.CAVE_EXIT);
    placement.lost = true;
    expectNoArrival(
      () => throughGate(table, 'orphan level up > silesia', HEXOBJECT_KEYS.CAVE_EXIT),
      'TRAVEL',
    );
  });

  it('REQ-JR-04 presence on a board without a held cell fails with NO_ARRIVAL', () => {
    const camp = campOf(surfaceTable());
    const { returnHex } = camp;
    takeHeroAway(camp);
    expectNoArrival(() => presenceOn(camp), 'PRESENCE');
    teleportHero(camp, returnHex!);
    expect(presenceOn(camp)).toEqual({
      locationKey: 'camping',
      mapId: camp.map.id,
      coordinates: heroCellOf(camp),
    });
  });
});
