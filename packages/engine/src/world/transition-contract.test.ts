import { heroCellOf } from './hero-presence';
import { createServerWorld } from './hero-presence-test-setup';
import { testGame } from './game-boards-test-setup';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NO_GEAR } from './hero-sight-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { CONTENT } from '../content/content-map';
import { STATIC_DRAWINGS, type StaticBoardDrawing } from '../content/boards';
import { formatBoardRow, parseBoardRows } from '../boards/board-rows';
import {
  transitionContractFailures,
  assertTransitionContracts,
  type TransitionContent,
} from '../content/boards/validate-transitions';
import type * as ContentMap from '../content/content-map';
import type * as Catalogue from '../content/boards/board-catalogue';
import {
  FIXTURE_BOARD,
  FIXTURE_DRAWING,
  campWithFixtureGate,
  contentWithGateBack,
  withTransitionFixture,
} from '../content/boards/transition-fixtures';

const HERO = 'hero-tr';
const CATALOGUE = '../content/boards/board-catalogue';
const CONTENT_MAP = '../content/content-map';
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
  const server = await import('./server-world');
  const open = await import('./open-board');
  const travel = await import('./travel');
  const validate = await import('../content/boards/validate-board-content');
  const projection = await import('./client-projection');
  const setup = await import('../aggregates/progress-state');
  const inventory = await import('../inventory/inventory-state');
  const boards = await import('./game-boards-test-setup');
  const presence = await import('./hero-presence-test-setup');
  const { heroCellOf } = await import('./hero-presence');
  return {
    ...server,
    ...open,
    ...travel,
    ...validate,
    ...projection,
    ...setup,
    ...inventory,
    heroCellOf,
    testGame: boards.testGame,
    createServerWorld: presence.createServerWorld,
    teleportHero: presence.teleportHero,
  };
}

describe('REQ-TR-02 a new board in another dimension is reachable with data only', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock(CONTENT_MAP, async (importOriginal) => {
      const original = await importOriginal<typeof ContentMap>();
      return { ...original, CONTENT: contentWithGateBack(original.CONTENT) };
    });
    vi.doMock(CATALOGUE, async (importOriginal) => {
      const original = await importOriginal<typeof Catalogue>();
      return {
        ...original,
        BOARD_CATALOGUE: withTransitionFixture(original.BOARD_CATALOGUE, original),
      };
    });
  });

  afterEach(() => {
    vi.doUnmock(CONTENT_MAP);
    vi.doUnmock(CATALOGUE);
    vi.resetModules();
  });

  it('REQ-TR-02 the fixture content loads and keeps the camp entry', async () => {
    const api = await engine();
    expect(() => api.validateBoardContent()).not.toThrow();
    const fresh = api.createServerWorld('camping', 'camp-2', 'seed', HERO, NO_GEAR, api.testGame());
    const baseline = createServerWorld('camping', 'camp-2', 'seed', HERO, NO_GEAR, testGame());
    expect(api.heroCellOf(fresh)).toEqual(heroCellOf(baseline));
    expect(fresh.locationKey).toBe('camping');
  });

  it('REQ-TR-02 without the crossing in data the same gate fails content load', async () => {
    const api = await engine();
    const camp = campWithFixtureGate({ transitionBoard: FIXTURE_BOARD });
    const { STATIC_DRAWINGS: drawings } = await import('../content/boards');
    const changed = drawings.map((drawing) => (drawing.id === 'camping' ? camp : drawing));
    expect(() => api.validateBoardContent(changed)).toThrow(/^TRANSITION_FOREIGN_DIMENSION/);
  });

  async function drawingsWithFixture(fixture: typeof FIXTURE_DRAWING) {
    const { STATIC_DRAWINGS: drawings } = await import('../content/boards');
    return drawings.map((drawing) => (drawing.id === FIXTURE_BOARD ? fixture : drawing));
  }

  it('REQ-TR-06 a target board without a gate back fails content load, with or without a marker', async () => {
    const api = await engine();
    const gateless = { ...FIXTURE_DRAWING, legend: {}, rows: ['.'] };
    for (const arrival of [{ columnIndex: 0, rowIndex: 0 }, undefined]) {
      const drawings = await drawingsWithFixture({ ...gateless, arrival });
      expect(() => api.validateBoardContent(drawings)).toThrow(/^TRANSITION_NO_GATE_BACK/);
    }
  });
});

describe('REQ-TR-07 a drawn gate that the engine cannot serve fails content load', () => {
  const drawingsWith = (id: string, patch: (drawing: StaticBoardDrawing) => StaticBoardDrawing) =>
    STATIC_DRAWINGS.map((drawing) => (drawing.id === id ? patch(drawing) : drawing));

  function openCellOf(id: string) {
    const { rows } = STATIC_DRAWINGS.find((drawing) => drawing.id === id)!;
    const grid = parseBoardRows(rows);
    const rowIndex = grid.findIndex((cells) => cells.includes('.'));
    return { columnIndex: grid[rowIndex].indexOf('.'), rowIndex };
  }

  function withLetter(drawing: StaticBoardDrawing, letter: string, hexobjectKey: string) {
    const grid = parseBoardRows(drawing.rows);
    const row = grid.findIndex((cells) => cells.includes('.'));
    grid[row][grid[row].indexOf('.')] = letter;
    const legend = { ...drawing.legend, [letter]: { hexobjectKey } };
    return { ...drawing, legend, rows: grid.map(formatBoardRow) };
  }

  it('REQ-TR-07 a cave entrance in the camp', () => {
    const drawings = drawingsWith('camping', (camp) => withLetter(camp, 'Z', CAVE_ENTRANCE));
    expect(codesOf(CONTENT, drawings)).toEqual(['TRANSITION_WRONG_BOARD']);
  });

  it('REQ-TR-07 two gates from one board to the same board', () => {
    const drawings = drawingsWith('camping', (camp) => withLetter(camp, 'Z', HOMELAND_GATE));
    expect(codesOf(CONTENT, drawings)).toEqual(['TRANSITION_AMBIGUOUS_GATE']);
  });

  it('REQ-TR-06 a lost level goes to a board with an arrival marker on open ground', () => {
    const content = contentWith(HEXOBJECT_KEYS.CAVE_EXIT, (entry) => {
      enterOf(entry).transition.to = { source: 'LEVEL_UP', orphanBoard: 'silesia-west' };
    });
    const at = (arrival: StaticBoardDrawing['arrival']) =>
      codesOf(
        content,
        drawingsWith('silesia-west', (west) => ({ ...west, arrival })),
      );
    expect(at({ columnIndex: 30, rowIndex: 6 })).toEqual(['TRANSITION_NO_ARRIVAL']);
    expect(at(openCellOf('silesia-west'))).toEqual([]);
  });
});
