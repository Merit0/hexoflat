import { heroCellOf } from './hero-presence';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_GEAR } from './hero-sight-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { CONTENT, type TContentCatalogue } from '../content/content-map';
import { hexobjectKeySchema, type TContentEntry } from '../content/content-schema';
import { assertDrawingSchemas } from '../content/boards/drawing-legend';
import { STATIC_DRAWINGS } from '../content/boards';
import { tokenTypeFailures } from '../content/validate-token-types';
import { validateContent } from '../content/validate-content';
import type * as Catalogue from '../content/boards/board-catalogue';
import type * as ContentMap from '../content/content-map';
import {
  FIXTURE_ARRIVAL,
  FIXTURE_BOARD,
  FIXTURE_GATE_AT,
} from '../content/boards/transition-fixtures';
import {
  FIXTURE_TOKEN_ENTRY,
  FIXTURE_TOKEN_KEY,
  FIXTURE_TOKEN_SPRITE,
  campWithFixtureToken,
  contentWithFixtureToken,
  withTokenTypeFixture,
} from '../content/boards/token-type-fixtures';
import { EHexActionType } from '../enums/hex-action-type';
import { getHexNeighbors } from '../utils/hex-utils';
import { tokenIdOn, tokenOn } from './token-commands';

const HERO = 'hero-tok';
const CATALOGUE = '../content/boards/board-catalogue';
const CONTENT_MAP = '../content/content-map';

function codesOf(content: TContentCatalogue) {
  return tokenTypeFailures(content).map(({ code, key }) => `${code} ${key}`);
}

function withFixtureEntry(patch: Partial<TContentEntry>): TContentCatalogue {
  return contentWithFixtureToken(CONTENT, { ...FIXTURE_TOKEN_ENTRY, ...patch } as TContentEntry);
}

function campDrawings() {
  const camp = campWithFixtureToken();
  return STATIC_DRAWINGS.map((drawing) => (drawing.id === 'camping' ? camp : drawing));
}

describe('REQ-TOK-04 a broken token type fails content load with a named error', () => {
  it('REQ-TOK-04 the shipped content has no token type failure', () => {
    expect(codesOf(CONTENT)).toEqual([]);
  });

  it('REQ-TOK-04 an unknown key in a drawing', () => {
    expect(() => assertDrawingSchemas([campWithFixtureToken()])).toThrow(/^TOKEN_UNKNOWN_KEY/);
    expect(() => validateContent(campDrawings())).toThrow(/TOKEN_UNKNOWN_KEY/);
    expect(hexobjectKeySchema.safeParse(FIXTURE_TOKEN_KEY).error?.issues[0].message).toBe(
      'TOKEN_UNKNOWN_KEY',
    );
  });

  it('REQ-TOK-04 a token type without a sprite path', () => {
    expect(codesOf(withFixtureEntry({ spritePath: undefined }))).toContain(
      `TOKEN_SPRITE_MISSING ${FIXTURE_TOKEN_KEY}`,
    );
  });

  it('REQ-TOK-04 a token type whose name is not an i18n key', () => {
    expect(codesOf(withFixtureEntry({ title: 'Heaven Gate' }))).toContain(
      `TOKEN_NAME_NOT_I18N ${FIXTURE_TOKEN_KEY}`,
    );
  });

  it('REQ-TOK-04 a token type filed under another key or with a bad key', () => {
    expect(codesOf(withFixtureEntry({ hexobjectKey: 'heaven-gate' }))).toContain(
      `TOKEN_KEY_MISMATCH ${FIXTURE_TOKEN_KEY}`,
    );
    const shouting = { ...CONTENT, Heaven_Gate: FIXTURE_TOKEN_ENTRY } as TContentCatalogue;
    expect(codesOf(shouting)).toContain('TOKEN_KEY_PATTERN Heaven_Gate');
  });

  it('REQ-TOK-04 a key that code names but content lacks', () => {
    const rest = Object.fromEntries(
      Object.entries(CONTENT).filter(([key]) => key !== HEXOBJECT_KEYS.CHEST),
    );
    expect(codesOf(rest as TContentCatalogue)).toEqual([`TOKEN_CODE_KEY_MISSING chest`]);
  });
});

describe('REQ-TOK-01 a new token type comes from content data only', () => {
  let fixtureEntry: TContentEntry = FIXTURE_TOKEN_ENTRY;

  beforeEach(() => {
    fixtureEntry = FIXTURE_TOKEN_ENTRY;
    vi.resetModules();
    vi.doMock(CONTENT_MAP, async (importOriginal) => {
      const original = await importOriginal<typeof ContentMap>();
      return { ...original, CONTENT: contentWithFixtureToken(original.CONTENT, fixtureEntry) };
    });
    vi.doMock(CATALOGUE, async (importOriginal) => {
      const original = await importOriginal<typeof Catalogue>();
      return {
        ...original,
        BOARD_CATALOGUE: withTokenTypeFixture(original.BOARD_CATALOGUE, original),
      };
    });
  });

  afterEach(() => {
    vi.doUnmock(CONTENT_MAP);
    vi.doUnmock(CATALOGUE);
    vi.resetModules();
  });

  async function engine() {
    const server = await import('./server-world');
    const open = await import('./open-board');
    const interaction = await import('../token-interaction/interact');
    const validate = await import('../content/validate-content');
    const setup = await import('../aggregates/progress-state');
    const inventory = await import('../inventory/inventory-state');
    const boards = await import('./game-boards-test-setup');
    const presence = await import('./hero-presence-test-setup');
    return {
      ...server,
      ...open,
      ...interaction,
      ...validate,
      ...setup,
      ...inventory,
      testGame: boards.testGame,
      createServerWorld: presence.createServerWorld,
      teleportHero: presence.teleportHero,
    };
  }

  async function campBesideFixtureToken() {
    const api = await engine();
    const camp = api.createServerWorld(
      'camping',
      'camp-tok',
      'seed',
      HERO,
      NO_GEAR,
      api.testGame(),
    );
    const stand = getHexNeighbors(FIXTURE_GATE_AT).find((hex) =>
      camp.map.cells.some(
        (tile) =>
          tile.coordinates.columnIndex === hex.columnIndex &&
          tile.coordinates.rowIndex === hex.rowIndex &&
          tokenIdOn(camp.map, tile) === null &&
          tile.cellType === 'ground',
      ),
    )!;
    api.teleportHero(camp, { ...stand });
    return { api, camp };
  }

  it('REQ-TOK-01 the fixture type loads with the whole content', async () => {
    const api = await engine();
    expect(() => api.validateContent()).not.toThrow();
  });

  it.skip('REQ-TOK-01 the fixture type is placed on the camp from its drawing @needs-tokens:drawn', async () => {
    const { camp } = await campBesideFixtureToken();
    const tile = camp.map.cells.find(
      ({ coordinates }) =>
        coordinates.columnIndex === FIXTURE_GATE_AT.columnIndex &&
        coordinates.rowIndex === FIXTURE_GATE_AT.rowIndex,
    );
    expect(tile ? tokenOn(camp.map, tile) : undefined).toMatchObject({
      hexobjectKey: FIXTURE_TOKEN_KEY,
      spritePath: FIXTURE_TOKEN_SPRITE,
      groupType: 'construction',
    });
  });

  it.skip('REQ-TOK-01 the hero enters it and lands on the Heaven arrival marker @needs-tokens:drawn', async () => {
    const { api, camp } = await campBesideFixtureToken();
    const out = api.interact(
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
      {
        toolId: `${HERO}:hand:weapon`,
        targetId: tokenIdOn(camp.map, { coordinates: FIXTURE_GATE_AT })!,
        action: EHexActionType.ENTER,
      },
    );
    if (!out.ok) throw new Error(out.code);
    expect(out.destination.locationKey).toBe(FIXTURE_BOARD);
    expect(heroCellOf(out.destination)).toEqual(FIXTURE_ARRIVAL);
    expect(out.progress.presence?.coordinates).toEqual(FIXTURE_ARRIVAL);
  });

  it('REQ-TOK-01 a fixture type without an i18n name fails the same content load', async () => {
    fixtureEntry = { ...FIXTURE_TOKEN_ENTRY, title: 'Heaven Gate' };
    const api = await engine();
    expect(() => api.validateContent()).toThrow(`TOKEN_NAME_NOT_I18N: [${FIXTURE_TOKEN_KEY}]`);
  });
});

describe('REQ-TOK-01 no source file outside fixture data names the fixture type', () => {
  const ROOTS = ['../../../engine/src', '../../../../apps/web/src', '../../../../apps/api/src'].map(
    (path) => fileURLToPath(new URL(path, import.meta.url)),
  );
  const FIXTURE_FILE = 'token-type-fixtures.ts';

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) return entry === 'node_modules' ? [] : sourceFiles(path);
      return /\.(ts|vue)$/.test(entry) && entry !== FIXTURE_FILE ? [path] : [];
    });
  }

  it('REQ-TOK-01 only the fixture data file holds the key', () => {
    const naming = ROOTS.flatMap(sourceFiles).filter((path) =>
      readFileSync(path, 'utf8').includes(FIXTURE_TOKEN_KEY),
    );
    expect(naming).toEqual([]);
    expect(Object.values(HEXOBJECT_KEYS)).not.toContain(FIXTURE_TOKEN_KEY);
  });
});
