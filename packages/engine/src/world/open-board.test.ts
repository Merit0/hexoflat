import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DELVE_PROFILES } from '../content/delves';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { DELVE_LOCATION, SURFACE_LOCATION_KEYS } from '../registry/location-key';
import { HERO, SEED, inside } from './delve-world-test-setup';
import { bossTable, throughGate, visitTable } from './journey-matrix-test-setup';
import { openBoard } from './open-board';
import { createServerWorld } from './hero-presence-test-setup';
import { serializeWorld, type ServerWorld } from './server-world';
import { serializeWorldDocument } from './static-board-document';
import { testGame } from './game-boards-test-setup';

const READER = { heroId: HERO, sight: NO_GEAR };

function reopened(document: unknown): ServerWorld {
  return openBoard({ kind: 'STORED', document, now: 1_000 }, { ...READER, game: testGame() });
}

function withoutOwner(document: object): object {
  const old: Record<string, unknown> = { ...document };
  delete old.owner;
  return old;
}

describe('REQ-JR-07 a board carries its owner: WORLD for static boards, VISIT for delve levels', () => {
  it.skip.each(SURFACE_LOCATION_KEYS)('REQ-JR-07 static board %s is owned by WORLD', (key) => {
    const world = createServerWorld(key, `${key}-1`, SEED, HERO, NO_GEAR, testGame());
    expect(world.descriptor?.kind).toBe('STATIC');
    expect(world.owner).toBe('WORLD');
  });

  it.skip('REQ-JR-07 the catalogue delve location is owned by VISIT', () => {
    expect(createServerWorld(DELVE_LOCATION, 'cave-1', SEED, HERO, NO_GEAR, testGame()).owner).toBe(
      'VISIT',
    );
  });

  it.skip.each(DELVE_PROFILES.map(({ id }) => id))(
    'REQ-JR-07 the first level of delve %s is owned by VISIT',
    (profileId) => {
      expect(inside(profileId).run.world.owner).toBe('VISIT');
    },
  );

  it.skip('REQ-JR-07 a descended level and a boss level are owned by VISIT', () => {
    const table = visitTable();
    throughGate(table, 'descend fresh 0 > 1', HEXOBJECT_KEYS.DELVE_DESCENT);
    expect(table.run.world.owner).toBe('VISIT');
    expect(bossTable().run.world.owner).toBe('VISIT');
  });

  it.skip('REQ-JR-07 the owner is saved with the board document and read back', () => {
    const camp = createServerWorld('camping', 'camp-1', SEED, HERO, NO_GEAR, testGame());
    const level = visitTable().run.world;
    for (const world of [camp, level]) {
      const document = serializeWorldDocument(world);
      expect(document.owner).toBe(world.owner);
      expect(reopened(JSON.parse(JSON.stringify(document))).owner).toBe(world.owner);
    }
  });

  it.skip('REQ-JR-07 a document without owner is not read', () => {
    const camp = createServerWorld('camping', 'camp-1', SEED, HERO, NO_GEAR, testGame());
    const level = visitTable().run.world;
    expect(() => reopened(withoutOwner(serializeWorldDocument(camp)))).toThrow();
    expect(() => reopened(withoutOwner(serializeWorldDocument(level)))).toThrow();
  });

  it.skip('REQ-JR-07 a document of an old format is refused with SAVE_FORMAT_UNSUPPORTED', () => {
    const camp = createServerWorld('camping', 'camp-1', SEED, HERO, NO_GEAR, testGame());
    const level = visitTable().run.world;
    for (const old of [serializeWorld(camp), serializeWorld(level), { format: 'static-board' }])
      expect(() => reopened(JSON.parse(JSON.stringify(old)))).toThrow(
        expect.objectContaining({ code: 'SAVE_FORMAT_UNSUPPORTED' }),
      );
  });
});

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const ROOTS = ['packages/engine/src', 'apps/web/src', 'apps/api/src'];
const BUILDS_A_BOARD =
  /(?<!function\s)\b(buildServerWorld|runBoardPipeline|deserializeWorldDocument|deserializeWorld|deserializeClientWorld)\(|\.create\(\{\s*(?:boardId:[^,]+,\s*)?seed/;
const TEST_FILE = /\.(test|spec)\.ts$|-test-(setup|support)\.ts$|[\\/]test-support[\\/]/;

const JUSTIFIED: Record<string, string> = {
  'packages/engine/src/world/open-board.ts': 'the one dispatcher',
  'packages/engine/src/world/static-board-document.ts':
    'the drawing template of the static codec and the STORED reader openBoard calls',
  'packages/engine/src/registry/world-map-registry.ts': 'the catalogue creator openBoard calls',
  'packages/engine/src/battle/battlefield.ts': 'battlefield, phase T4',
  'packages/engine/src/delves/simulate-delves.ts': 'recipe simulator',
  'packages/engine/src/content/delves/validate-delve-recipes.ts': 'recipe validator',
  'packages/engine/src/content/loot-economy-setup.ts': 'loot economy measure of a bare cave map',
  'apps/web/src/composables/use-board-model-draft.ts': 'dev board editor preview',
  'apps/web/src/services/dev/board-model-save-handler.ts': 'dev board editor validation',
  'apps/web/src/services/player/world-sync.ts': 'the client reads the server projection',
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
