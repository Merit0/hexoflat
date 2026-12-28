import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NO_GEAR } from './hero-sight-test-setup';
import { DELVE_LOCATION, LOCATION_KEYS, SURFACE_LOCATION_KEYS } from '../registry/location-key';
import { DELVE_PROFILES } from '../content/delves';
import { delveLevelRecipeId } from '../delves/delve-levels';
import { emptyDelves, enterDelveLevel, openDelve } from '../delves/delve-record';
import { createDelveWorld } from './delve-world';
import { reloadedWorld } from './saved-board-test-setup';
import { HERO, SEED } from './delve-world-test-setup';
import { openBoard } from './open-board';
import { createServerWorld } from './hero-presence-test-setup';
import { type ServerWorld } from './server-world';
import { serializeWorldDocument } from './static-board-document';
import { testGame } from './game-boards-test-setup';

const READER = { heroId: HERO, sight: NO_GEAR };

function reopened(document: unknown): ServerWorld {
  return openBoard(
    { kind: 'STORED', document, stacks: [], explored: [], drawnChanges: [] },
    { ...READER, game: testGame() },
  );
}

function withoutOwner(document: object): object {
  const old: Record<string, unknown> = { ...document };
  delete old.owner;
  return old;
}

describe('REQ-JR-07 a board carries its owner: WORLD for static boards, VISIT for delve levels', () => {
  it.each(SURFACE_LOCATION_KEYS)('REQ-JR-07 static board %s is owned by WORLD', (key) => {
    const world = createServerWorld(key, `${key}-1`, SEED, HERO, NO_GEAR, testGame());
    expect(world.descriptor?.kind).toBe('STATIC');
    expect(world.owner).toBe('WORLD');
  });

  it('REQ-JR-07 the catalogue delve location is owned by VISIT', () => {
    expect(createServerWorld(DELVE_LOCATION, 'cave-1', SEED, HERO, NO_GEAR, testGame()).owner).toBe(
      'VISIT',
    );
  });

  it('REQ-JR-07 the owner is saved with the board document and read back', () => {
    const camp = createServerWorld('camping', 'camp-1', SEED, HERO, NO_GEAR, testGame());
    const level = createServerWorld(DELVE_LOCATION, 'cave-1', SEED, HERO, NO_GEAR, testGame());
    for (const world of [camp, level]) {
      const document = serializeWorldDocument(world);
      expect(document.owner).toBe(world.owner);
      expect(reopened(JSON.parse(JSON.stringify(document))).owner).toBe(world.owner);
    }
  });

  it('REQ-JR-07 a document without owner is not read', () => {
    const camp = createServerWorld('camping', 'camp-1', SEED, HERO, NO_GEAR, testGame());
    const level = createServerWorld(DELVE_LOCATION, 'cave-1', SEED, HERO, NO_GEAR, testGame());
    expect(() => reopened(withoutOwner(serializeWorldDocument(camp)))).toThrow();
    expect(() => reopened(withoutOwner(serializeWorldDocument(level)))).toThrow();
  });

  it('REQ-JR-07 a document of an old format is refused with SAVE_FORMAT_UNSUPPORTED', () => {
    const camp = createServerWorld('camping', 'camp-1', SEED, HERO, NO_GEAR, testGame());
    const level = createServerWorld(DELVE_LOCATION, 'cave-1', SEED, HERO, NO_GEAR, testGame());
    const withoutFormat = [camp, level].map((world) => ({
      ...serializeWorldDocument(world),
      format: undefined,
    }));
    for (const old of [...withoutFormat, { format: 'static-board' }])
      expect(() => reopened(JSON.parse(JSON.stringify(old)))).toThrow(
        expect.objectContaining({ code: 'SAVE_FORMAT_UNSUPPORTED' }),
      );
  });
});

const [PROFILE] = DELVE_PROFILES;

function openedLevel(index: number): ServerWorld {
  const opened = openDelve(emptyDelves(), {
    heroId: HERO,
    entranceId: 'silesia.10:3',
    secret: SEED,
    profile: PROFILE,
  });
  const { record } = enterDelveLevel(opened.delves, opened.record, { heroId: HERO, index });
  return createDelveWorld(record, HERO, NO_GEAR, testGame());
}

const opened = (key: (typeof LOCATION_KEYS)[number]) =>
  createServerWorld(key, `${key}-1`, SEED, HERO, NO_GEAR, testGame());

const LEVELS: [string, number][] = [
  ['delve-small-cave', 0],
  ['delve-cave', 1],
  ['cave-boss', 2],
];
const BOARDS: [string, () => ServerWorld][] = [
  ...LOCATION_KEYS.map((key): [string, () => ServerWorld] => [key, () => opened(key)]),
  ...LEVELS.map(([recipeId, index]): [string, () => ServerWorld] => [
    recipeId,
    () => openedLevel(index),
  ]),
];

describe('REQ-BOARD-MAP a board knows the map that owns it', () => {
  it.each(BOARDS)('REQ-BOARD-MAP-01 %s keeps its id and map id after a reload', (_, open) => {
    const { map } = open();

    const { map: restored } = reloadedWorld(open());

    expect([restored.id, restored.mapId]).toEqual([map.id, map.mapId]);
  });

  it('REQ-BOARD-MAP-02 the levels are the three level recipes of the dungeon', () => {
    expect(
      (['entry', 'cave', 'boss'] as const).map((kind) => delveLevelRecipeId(PROFILE, kind)),
    ).toEqual(LEVELS.map(([recipeId]) => recipeId));
  });

  it.each(LEVELS)('REQ-BOARD-MAP-02 level %s belongs to cave', (recipeId, index) => {
    const { map, descriptor } = openedLevel(index);

    expect(descriptor).toMatchObject({ recipeId });
    expect(map.mapId).toBe('cave');
  });

  it.each(SURFACE_LOCATION_KEYS)(
    'REQ-BOARD-MAP-02 static board %s belongs to its own map',
    (key) => {
      expect(opened(key).map.mapId).toBe(key);
    },
  );

  it.each<[string, () => ServerWorld, string | undefined]>([
    ['a static document without a locationKey', () => opened('silesia'), undefined],
    ['a static document of an unknown map', () => opened('silesia'), 'atlantis'],
    ['a level document without a locationKey', () => openedLevel(1), undefined],
    ['a level document of an unknown map', () => openedLevel(1), 'atlantis'],
    ['a level document that names its recipe', () => openedLevel(1), 'delve-cave'],
  ])('REQ-BOARD-MAP-03 refuses %s', (_, open, locationKey) => {
    const document = { ...serializeWorldDocument(open()), locationKey };

    expect(() => reopened(document)).toThrow(
      expect.objectContaining({ code: 'SAVE_DOCUMENT_INVALID' }) as Error,
    );
  });

  it.each(['silesia', 'camping'] as const)(
    'REQ-BOARD-MAP-06 refuses a dungeon level stored under the drawn map %s',
    (locationKey) => {
      const document = { ...serializeWorldDocument(openedLevel(1)), locationKey };

      expect(() => reopened(document)).toThrow(
        expect.objectContaining({
          code: 'SAVE_DOCUMENT_INVALID',
          cause: expect.objectContaining({
            message: `map ${locationKey} does not open generated boards`,
          }) as Error,
        }) as Error,
      );
    },
  );
});

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const ROOTS = ['packages/engine/src', 'apps/web/src', 'apps/api/src'];
const BUILDS_A_BOARD =
  /(?<!function\s)\b(buildServerWorld|runBoardPipeline|deserializeWorldDocument)\(|\.create\(\{\s*(?:boardId:[^,]+,\s*)?seed/;
const TEST_FILE = /\.(test|spec)\.ts$|-test-(setup|support)\.ts$|[\\/]test-support[\\/]/;

const JUSTIFIED: Record<string, string> = {
  'packages/engine/src/world/open-board.ts': 'the one dispatcher',
  'packages/engine/src/world/static-board-document.ts':
    'the drawing template of the static codec and the STORED reader openBoard calls',
  'packages/engine/src/registry/world-map-registry.ts': 'the catalogue creator openBoard calls',
  'packages/engine/src/content/boards/validate-board-content.ts': 'drawing validator',
  'packages/engine/src/content/delves/validate-delve-recipes.ts': 'recipe validator',
  'apps/web/src/composables/use-board-model-draft.ts': 'dev board editor preview',
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === 'node_modules' ? [] : sourceFiles(path);
    return /\.(ts|vue)$/.test(entry) && !TEST_FILE.test(path) ? [path] : [];
  });
}

describe('REQ-JR-05 every world board is built or loaded through openBoard', () => {
  it('REQ-JR-05 only openBoard and the justified exceptions build a board', () => {
    const building = ROOTS.flatMap((root) => sourceFiles(join(REPO, root)))
      .filter((path) => BUILDS_A_BOARD.test(readFileSync(path, 'utf8')))
      .map((path) => relative(REPO, path).split('\\').join('/'))
      .sort();
    expect(building).toEqual(Object.keys(JUSTIFIED).sort());
  });
});
