import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EDimension } from '../dimensions/dimensions';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { CONTENT } from '../content/content-map';
import { STATIC_DRAWINGS } from '../content/boards';
import {
  transitionContractFailures,
  assertTransitionContracts,
  type TransitionContent,
} from '../content/boards/validate-transitions';
import type * as Catalogue from '../content/boards/board-catalogue';
import {
  FIXTURE_ARRIVAL,
  FIXTURE_BOARD,
  FIXTURE_DRAWING,
  FIXTURE_GATE_AT,
  campWithFixtureGate,
  withTransitionFixture,
} from '../content/boards/transition-fixtures';
import { getHexNeighbors } from '../utils/hex-utils';
import { tokenIdOn } from './token-commands';

const HERO = 'hero-tr';
const CATALOGUE = '../content/boards/board-catalogue';
const { CAVE_ENTRANCE, HOMELAND_GATE, TREE } = HEXOBJECT_KEYS;

function contentWith(
  key: string,
  patch: (entry: Record<string, unknown>) => void,
): TransitionContent {
  const entry = structuredClone(CONTENT[key as keyof typeof CONTENT]) as Record<string, unknown>;
  patch(entry);
  return { ...CONTENT, [key]: entry };
}

function codesOf(content: TransitionContent = CONTENT, drawings = STATIC_DRAWINGS) {
  return [...new Set(transitionContractFailures(content, drawings).map(({ code }) => code))];
}

function enterOf(entry: Record<string, unknown>) {
  return entry.enter as { type: 'WORLD'; transition: Record<string, unknown> };
}

describe('REQ-TR-03 a broken transition contract fails content load with a named error', () => {
  it('REQ-TR-03 the shipped content has no transition failure', () => {
    expect(codesOf()).toEqual([]);
    expect(() => assertTransitionContracts()).not.toThrow();
  });

  it('REQ-TR-03 an unknown target board', () => {
    const content = contentWith(HOMELAND_GATE, (entry) => {
      enterOf(entry).transition.to = { source: 'BOARD', board: 'no-such-board' };
    });
    expect(codesOf(content)).toEqual(['TRANSITION_UNKNOWN_TARGET']);
    expect(() => assertTransitionContracts(content)).toThrow(/^TRANSITION_UNKNOWN_TARGET/);
  });

  it('REQ-TR-03 a delve level as a board target', () => {
    const content = contentWith(HOMELAND_GATE, (entry) => {
      enterOf(entry).transition.to = { source: 'BOARD', board: 'cave' };
    });
    expect(codesOf(content)).toEqual(['TRANSITION_UNKNOWN_TARGET']);
  });

  it('REQ-TR-03 an unknown board in a placement override', () => {
    const camp = campWithFixtureGate({ transitionBoard: 'no-such-board' });
    const drawings = STATIC_DRAWINGS.map((drawing) => (drawing.id === 'camping' ? camp : drawing));
    expect(codesOf(CONTENT, drawings)).toEqual(['TRANSITION_UNKNOWN_TARGET']);
  });

  it('REQ-TR-03 a transition token without a contract', () => {
    const content = contentWith(HOMELAND_GATE, (entry) => {
      entry.enter = { type: 'WORLD' };
    });
    expect(codesOf(content)).toEqual(['TRANSITION_CONTRACT_MISSING']);
    expect(() => assertTransitionContracts(content)).toThrow(/^TRANSITION_CONTRACT_MISSING/);
  });

  it('REQ-TR-03 a contract on a token without the ENTER action', () => {
    const content = contentWith(HOMELAND_GATE, (entry) => {
      entry.actions = {};
    });
    expect(codesOf(content)).toEqual(['TRANSITION_WITHOUT_ENTER']);
    expect(() => assertTransitionContracts(content)).toThrow(/^TRANSITION_WITHOUT_ENTER/);
  });

  it('REQ-TR-03 a placement override on a token without the ENTER action', () => {
    const camp = {
      ...campWithFixtureGate(),
      legend: {
        ...campWithFixtureGate().legend,
        Z: { hexobjectKey: TREE, overrides: { transitionBoard: 'silesia' } },
      },
    };
    const drawings = STATIC_DRAWINGS.map((drawing) => (drawing.id === 'camping' ? camp : drawing));
    expect(codesOf(CONTENT, drawings)).toEqual(['TRANSITION_WITHOUT_ENTER']);
  });

  it('REQ-TR-03 a foreign dimension the contract does not allow', () => {
    const content = contentWith(CAVE_ENTRANCE, (entry) => {
      delete enterOf(entry).transition.crossesDimension;
    });
    expect(codesOf(content)).toEqual(['TRANSITION_FOREIGN_DIMENSION']);
    expect(() => assertTransitionContracts(content)).toThrow(/^TRANSITION_FOREIGN_DIMENSION/);
  });
});

describe('REQ-TR-04 travel and delve code name no gate target by key', () => {
  const SOURCE_ROOT = new URL('../', import.meta.url);
  const SCANNED = [
    'world/travel.ts',
    'world/resolve-transition.ts',
    'world/hero-placement.ts',
    'map/transition-contract-of.ts',
    'dimensions/world-connections.ts',
    'delves/delve-commands.ts',
    'delves/delve-record.ts',
    'content/delves/validate-delves.ts',
  ];
  const GATE_KEYS = [
    'HOMELAND_GATE',
    'CAMPING_ENTRANCE',
    'CAVE_ENTRANCE',
    'CAVE_EXIT',
    'DELVE_DESCENT',
    'DELVE_EXIT_PORTAL',
    'homeland-gate',
    'camping-entrance',
    'cave-entrance',
    'cave-exit',
    'delve-descent',
    'delve-exit-portal',
  ];

  it.each(SCANNED)('REQ-TR-04 %s has no per-key target branch', (path) => {
    const source = readFileSync(new URL(path, SOURCE_ROOT), 'utf8');
    expect(GATE_KEYS.filter((key) => source.includes(key))).toEqual([]);
  });
});

async function engine() {
  const [server, open, travel, validate, projection, setup] = await Promise.all([
    import('./server-world'),
    import('./open-board'),
    import('./travel'),
    import('../content/boards/validate-board-content'),
    import('./client-projection'),
    import('../aggregates/progress-state'),
  ]);
  const inventory = await import('../inventory/inventory-state');
  const boards = await import('./game-boards-test-setup');
  const presence = await import('./hero-presence-test-setup');
  return {
    ...server,
    ...open,
    ...travel,
    ...validate,
    ...projection,
    ...setup,
    ...inventory,
    testGame: boards.testGame,
    createServerWorld: presence.createServerWorld,
    teleportHero: presence.teleportHero,
  };
}

describe('REQ-TR-02 a new board in another dimension is reachable with data only', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock(CATALOGUE, async (importOriginal) => {
      const original = await importOriginal<typeof Catalogue>();
      return {
        ...original,
        BOARD_CATALOGUE: withTransitionFixture(original.BOARD_CATALOGUE, original),
      };
    });
  });

  afterEach(() => {
    vi.doUnmock(CATALOGUE);
    vi.resetModules();
  });

  async function campBesideFixtureGate() {
    const api = await engine();
    const camp = api.createServerWorld('camping', 'camp-1', 'seed', HERO, NO_GEAR, api.testGame());
    const stand = getHexNeighbors(FIXTURE_GATE_AT).find((hex) =>
      camp.map.tiles.some(
        (tile) =>
          tile.coordinates.columnIndex === hex.columnIndex &&
          tile.coordinates.rowIndex === hex.rowIndex &&
          tokenIdOn(camp.map, tile) === null &&
          tile.terrain === 'ground',
      ),
    )!;
    api.teleportHero(camp, { ...stand });
    return { api, camp };
  }

  it.skip('REQ-TR-02 the fixture content loads and keeps the camp entry', async () => {
    const { api, camp } = await campBesideFixtureGate();
    expect(() => api.validateBoardContent()).not.toThrow();
    const fresh = api.createServerWorld('camping', 'camp-2', 'seed', HERO, NO_GEAR, api.testGame());
    expect(fresh.heroCoordinates).toEqual({ columnIndex: 7, rowIndex: 5 });
    expect(camp.locationKey).toBe('camping');
  });

  it.skip('REQ-TR-02 the fixture gate takes the hero to the fixture board in Heaven', async () => {
    const { api, camp } = await campBesideFixtureGate();
    const out = api.travelWorld(
      {
        world: camp,
        progress: api.emptyProgressState(HERO),
        inventory: api.emptyInventoryState(HERO),
        heroId: HERO,
        now: 1_000,
        loadStored: () => null,
        loadById: () => null,
        create: (key) =>
          api.createServerWorld(key, `fresh-${key}`, 'seed', HERO, NO_GEAR, api.testGame()),
        game: api.testGame(),
      },
      { kind: 'gate', coordinates: FIXTURE_GATE_AT },
    );
    if (!out.ok) throw new Error(out.code);
    expect(out.destination.locationKey).toBe(FIXTURE_BOARD);
    expect(out.destination.descriptor).toMatchObject({ kind: 'STATIC', id: FIXTURE_BOARD });
    expect(FIXTURE_DRAWING.dimension).toBe(EDimension.HEAVEN);
    expect(out.progress.presence).toMatchObject({ locationKey: FIXTURE_BOARD });
    expect(out.destination.heroCoordinates).toEqual(FIXTURE_ARRIVAL);
    expect(out.progress.presence?.coordinates).toEqual(FIXTURE_ARRIVAL);
  });

  it.skip('REQ-TR-02 without the crossing in data the same gate fails content load', async () => {
    const { api } = await campBesideFixtureGate();
    const camp = campWithFixtureGate({ transitionBoard: FIXTURE_BOARD });
    const { STATIC_DRAWINGS: drawings } = await import('../content/boards');
    const changed = drawings.map((drawing) => (drawing.id === 'camping' ? camp : drawing));
    expect(() => api.validateBoardContent(changed)).toThrow(/^TRANSITION_FOREIGN_DIMENSION/);
  });

  async function drawingsWithFixture(fixture: typeof FIXTURE_DRAWING) {
    const { STATIC_DRAWINGS: drawings } = await import('../content/boards');
    return drawings.map((drawing) => (drawing.id === FIXTURE_BOARD ? fixture : drawing));
  }

  it.skip('REQ-TR-06 a target board with no resolvable arrival fails content load', async () => {
    const { api } = await campBesideFixtureGate();
    const drawings = await drawingsWithFixture({ ...FIXTURE_DRAWING, arrival: undefined });
    expect(() => api.validateBoardContent(drawings)).toThrow(/^TRANSITION_NO_ARRIVAL/);
  });

  it.skip('REQ-TR-06 an arrival marker off open ground fails content load', async () => {
    const { api } = await campBesideFixtureGate();
    const walled = { ...FIXTURE_DRAWING, arrival: { columnIndex: 30, rowIndex: 6 } };
    const drawings = await drawingsWithFixture(walled);
    expect(() => api.validateBoardContent(drawings)).toThrow(/^TRANSITION_NO_ARRIVAL/);
  });

  it.skip('REQ-TR-05 the projection sends the client no transition target', async () => {
    const { api, camp } = await campBesideFixtureGate();
    const projected = JSON.stringify(api.projectWorldForClient(api.serializeWorld(camp), 'PLAYER'));
    const unfogged = JSON.stringify(
      api.projectWorldForClient(api.serializeWorld(camp), 'DEV_WHOLE_BOARD'),
    );
    for (const json of [projected, unfogged]) {
      expect(json).not.toContain('transition');
      expect(json).not.toContain(FIXTURE_BOARD);
    }
    expect(JSON.stringify(api.serializeWorld(camp))).toContain(FIXTURE_BOARD);
  });
});
