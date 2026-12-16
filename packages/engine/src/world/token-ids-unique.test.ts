import { boardFieldSchema } from '../boards/board-field';
import { fieldLooks } from '../battle/battle-test-setup';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { battleBoardMapId } from '../battle/battle-field';
import { battlefieldSeed, generateBattlefield } from '../battle/battlefield';
import { deployBattle } from '../battle/battlefield-setup';
import { hero } from '../battle/battle-test-setup';
import { warrior, won } from '../battle/collect-test-setup';
import { BATTLE_CENTRE } from '../battle/hex-battle-geom';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { JOURNEY_SCENARIOS } from './journey-scenarios-test-setup';
import type { ServerWorld } from './server-world';
import { tokenOn } from './token-commands';

function worldTokenIds(world: ServerWorld): string[] {
  return world.map.tiles.flatMap((tile) =>
    [tokenOn(world.map, tile), tokenOn(world.map, tile, 'COVERED')].flatMap((object) =>
      object && object.id !== fixtureTokenId(object.hexobjectKey, tile.coordinates)
        ? [object.id]
        : [],
    ),
  );
}

function battleTokenIds(battleId: string): string[] {
  const field = generateBattlefield(
    'crypt',
    battlefieldSeed(battleId, 0),
    battleBoardMapId(battleId),
  );
  const { setup } = deployBattle({
    battleId,
    field,
    heroes: [hero(BATTLE_CENTRE, { id: 'hero-1' })],
    members: ['skeleton-warrior', 'skeleton-archer'],
    direction: { x: -1, y: 0 },
    ambush: false,
  });
  const enemies = setup.creatures.filter(({ side }) => side === 'enemies');
  const graves = won(
    enemies.map(({ id, pos }) => warrior(id, pos)),
    { id: battleId, board: fieldLooks(boardFieldSchema.parse(setup.field)) },
  ).collect!.graves;
  return [
    ...setup.field.tokens.map(({ id }) => id),
    ...enemies.map(({ id }) => id),
    ...graves.map(({ id }) => id),
  ];
}

function sharedIds(boards: ReadonlyMap<string, readonly string[]>): string[] {
  const owner = new Map<string, string>();
  const shared = new Set<string>();
  for (const [board, ids] of boards)
    for (const id of new Set(ids)) {
      const first = owner.get(id);
      if (first !== undefined && first !== board) shared.add(id);
      else owner.set(id, board);
    }
  return [...shared].sort();
}

describe('REQ-ID-01 a token id names one token on one board', () => {
  it.skip('REQ-ID-01 the REQ-JR-01 matrix and two battles put no token id on two boards', () => {
    const boards = new Map<string, string[]>();
    for (const { name, play } of JOURNEY_SCENARIOS) {
      const { table } = play();
      for (const world of [...table.docs.values(), table.run.world]) {
        const ids = worldTokenIds(world);
        expect(ids.length, `${name} ${world.mapId}`).toBeGreaterThan(0);
        const board = world.map.tokenIds!.boardId;
        boards.set(board, [...(boards.get(board) ?? []), ...ids]);
      }
    }
    for (const battleId of ['squad-a#0', 'squad-b#0'])
      boards.set(battleBoardMapId(battleId), battleTokenIds(battleId));
    expect(boards.size).toBeGreaterThan(4);
    expect(sharedIds(boards)).toEqual([]);
    for (const [board, ids] of boards)
      for (const id of ids) expect(id.startsWith(`${board}:`), `${board} holds ${id}`).toBe(true);
  });
});

function coveredPairs(world: ServerWorld): [string, string][] {
  return world.map.tiles.flatMap((tile): [string, string][] => {
    const top = tokenOn(world.map, tile);
    const covered = tokenOn(world.map, tile, 'COVERED');
    return top && covered ? [[top.id, covered.id]] : [];
  });
}

describe('REQ-REG-03 a covered token and the token on top of it have different ids', () => {
  it.skip('REQ-ID-01 REQ-REG-03 every covered token of the REQ-JR-01 matrix has its own id', () => {
    const pairs = JOURNEY_SCENARIOS.flatMap(({ play }) => {
      const { table } = play();
      return [...table.docs.values(), table.run.world].flatMap(coveredPairs);
    });
    expect(pairs.length).toBeGreaterThan(0);
    for (const [top, covered] of pairs) {
      expect(covered).not.toBe(top);
      expect(covered).toBe(`${top}:covered`);
    }
  });
});

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const ROOTS = ['packages/engine/src', 'apps/web/src', 'apps/api/src'];
const TEST_FILE = /\.(test|spec)\.ts$|-test-setup\.ts$|[\\/]test-support[\\/]/;
const FALLBACKS: readonly [string, RegExp][] = [
  ['cell and key id', /\$\{coordinateKey\([^)]*\)\}:\$\{[\w.]*[kK]ey\}/],
  ['default id from a cell', /\bid\s*=\s*`\$\{coordinateKey\(/],
  ['fixed battle board', /BATTLE_BOARD_ID|(?:drawnTokenId|playTokenId)\(\s*['"`]battle['"`]/],
  ['token id without a board', /TokenId\(\)\s*:\s*string\s*\|\s*undefined/],
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === 'node_modules' ? [] : sourceFiles(path);
    return /\.(ts|vue)$/.test(entry) && !TEST_FILE.test(path) ? [path] : [];
  });
}

describe('REQ-ID-02 no token id is made without its board', () => {
  it('REQ-ID-02 the source has no cell-and-key fallback and no fixed battle prefix', () => {
    const found = ROOTS.flatMap((root) => sourceFiles(join(REPO, root))).flatMap((path) => {
      const text = readFileSync(path, 'utf8');
      return FALLBACKS.filter(([, pattern]) => pattern.test(text)).map(
        ([name]) => `${relative(REPO, path)}: ${name}`,
      );
    });
    expect(found).toEqual([]);
  });
});
