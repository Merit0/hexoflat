import { setField } from './participants';
import { reloadedBattle } from './battle-entry-test-setup';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOARD_COLUMNS, BOARD_ROWS } from '../boards/board-size';
import { boardFieldOf, boardFieldSchema } from '../boards/board-field';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { BATTLEFIELD_CRYPT_MODEL } from '../content/boards/models/battlefield-crypt';
import { isContentKey } from '../content/content-keys';
import { CONTENT } from '../content/content-map';
import type { BattleCapabilities } from '../content/content-schema';
import { RecipeSchema, type BoardRecipeInput } from '../content/boards/recipe-schema';
import HexMapModel from '../map/models/hex-map-model';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { openBattlefieldBoard, openBoard } from '../world/open-board';
import { createServerWorld } from '../world/hero-presence-test-setup';
import { isPassableHex, pushableAt } from './battle-board';
import { BATTLE_RULES } from './battle-content';
import {
  battleBoardMapId,
  battleCapabilitiesOf,
  capableTokens,
  pushWeightOf,
} from './battle-field';

import {
  battleWith,
  eventTypes,
  giveTurn,
  hero,
  heroDoes,
  hexagonBoard,
  rejectionOf,
  rightAnswer,
  skeleton,
  TEST_TOKEN_SECRET,
} from './battle-test-setup';
import {
  BATTLEFIELD_BIOMES,
  battlefieldSeed,
  battlefieldVisibleArea,
  generateBattlefield,
  type BattlefieldBiome,
} from './battlefield';
import { BATTLE_CENTRE, battleDistance, hexInDirection, directionIndex } from './hex-battle-geom';
import { parseCoordinateKey } from '../boards/board-cell-map';
import { contentKey } from '../content/content-keys';
import { drawnTokenId } from '../boards/token-ids';
import { testGame } from '../world/game-boards-test-setup';
import { fieldOf } from './participants';
import { testBattleStart } from './battle-entry-test-setup';
import { tokenOnBoard } from '../world/token-commands';

vi.mock('../content/content-map', async (importOriginal) => {
  const real = await importOriginal<typeof import('../content/content-map')>();
  return {
    ...real,
    CONTENT: { ...real.CONTENT, tree: { ...real.CONTENT.tree }, hand: { ...real.CONTENT.hand } },
  };
});

const SEED = battlefieldSeed('board-type', 0);
const BOARD_ID = battleBoardMapId('board-type#0');
const SOURCE = { kind: 'BATTLE' as const, biome: 'crypt' as const, seed: SEED, boardId: BOARD_ID };

describe('REQ-BT-09 the battlefield is the world board type', () => {
  it.skip('REQ-BT-09 / REQ-REG-06 openBoard(BATTLE) uses the source game on the 18x17 frame', () => {
    const game = testGame();
    const source = createServerWorld('camping', 'source', SEED, 'hero', NO_GEAR, game);
    const board = openBoard(
      { ...SOURCE, locationKey: 'cave' },
      { game, heroId: 'hero', sight: NO_GEAR },
    );
    expect(game.boardOf(source.mapId)).toBe(source.map);
    expect(game.boardOf(board.mapId)).toBe(board.map);
    for (const token of boardFieldOf(board.map).tokens) {
      expect(game.tokenById(token.id)).toBe(tokenOnBoard(board.map, token.id));
    }
    expect(board.map).toBeInstanceOf(HexMapModel);
    expect([board.map.width, board.map.height]).toEqual([BOARD_COLUMNS, BOARD_ROWS]);
    expect(board.mapId).toBe(BOARD_ID);
    expect(board.heroCoordinates).toBeNull();
    expect(board.descriptor).toMatchObject({ kind: 'RECIPE', recipeId: 'battlefield-crypt' });
    const cells = board.map.tiles.map((tile) => tile.coordinates);
    expect(cells.some((cell) => battleDistance(cell, BATTLE_CENTRE) === 0)).toBe(true);
    expect(cells.every((cell) => battleDistance(cell, BATTLE_CENTRE) <= 5)).toBe(true);
  });

  it.skip('REQ-BT-09 the battle keeps the opened board as its cells and token placements', () => {
    const opened = openBattlefieldBoard('cave', SOURCE);
    const board = openBoard(
      { ...SOURCE, locationKey: 'cave' },
      { game: testGame(), heroId: 'hero', sight: NO_GEAR },
    );
    expect(opened.field).toEqual(boardFieldOf(board.map));
    expect(generateBattlefield('crypt', SEED, BOARD_ID)).toEqual(opened);
    expect(boardFieldSchema.parse(opened.field)).toEqual(opened.field);
    for (const token of opened.field.tokens) {
      expect(isContentKey(token.key), token.key).toBe(true);
      expect(battleCapabilitiesOf(token.key), token.key).not.toEqual({});
    }
    expect(capableTokens(opened.field, 'hazard').length).toBeGreaterThanOrEqual(1);
    expect(capableTokens(opened.field, 'blocks').length).toBeGreaterThan(0);
  });

  it('REQ-BT-09 every battlefield token carries a board-scoped drawn id', () => {
    for (let n = 0; n < 20; n += 1) {
      const seed = battlefieldSeed(`ids-${n}`, 0);
      const { field } = generateBattlefield('crypt', seed, battleBoardMapId(seed));
      for (const token of field.tokens) {
        expect(token.id).toBe(drawnTokenId(battleBoardMapId(seed), token.at));
      }
      expect(new Set(field.tokens.map(({ id }) => id)).size).toBe(field.tokens.length);
    }
  });

  it.skip('REQ-BT-09 a world board reads as the same cells and token placements', () => {
    const world = createServerWorld(
      'silesia',
      'board-type',
      'board-type',
      'hero',
      NO_GEAR,
      testGame(),
    );
    const field = boardFieldOf(world.map);
    expect(boardFieldSchema.parse(field)).toEqual(field);
    expect(field.tokens.length).toBeGreaterThan(0);
  });
});

const ENGINE = join(__dirname, '..');
const WEB = join(__dirname, '../../../../apps/web/src');
const OLD_FIELD_TYPES =
  /\bBattleTerrain\b|\bBoulder\b|\bboulderSchema\b|\bbattleTerrainSchema\b|\bBATTLE_TERRAINS\b|\bboulders\b/;
const TOKEN_KEYS = /HEXOBJECT_KEYS\.(ROCK|STONE_WALL)|'rock'|'stone-wall'|contentKey\('saw'\)/;

function sourceFiles(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const path = join(root, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    if (!/\.(ts|vue)$/.test(name) || /\.(test|spec)\.ts$|test-setup\.ts$|fixture\.ts$/.test(name))
      return [];
    return [path];
  });
}

function offenders(root: string, pattern: RegExp, justified: string[]): string[] {
  return sourceFiles(root)
    .map((path) => relative(root, path))
    .filter((path) => !justified.includes(path))
    .filter((path) =>
      readFileSync(join(root, path), 'utf8')
        .split('\n')
        .some((line) => pattern.test(line) && !line.trimStart().startsWith("'")),
    );
}

describe('REQ-BT-09 no battle field type of its own for boulders and saws', () => {
  it('REQ-BT-09 engine and web code name no battle terrain or boulder field', () => {
    expect(offenders(ENGINE, OLD_FIELD_TYPES, [])).toEqual([]);
    expect(offenders(WEB, OLD_FIELD_TYPES, [])).toEqual([]);
  });

  it('REQ-BT-09 battle rules ask token capabilities and name no token key', () => {
    const battle = join(ENGINE, 'battle');
    expect(offenders(battle, TOKEN_KEYS, [])).toEqual([]);
  });
});

const COVERED = {
  ...BATTLEFIELD_CRYPT_MODEL,
  id: 'battlefield-covered',
  stages: {
    ...BATTLEFIELD_CRYPT_MODEL.stages,
    objects: [{ kind: 'battle-cover', cover: [2, 4], objects: ['stone-wall', 'rock'] }],
    checks: [{ ...BATTLEFIELD_CRYPT_MODEL.stages.checks[0], cover: [2, 4] }],
  },
} satisfies BoardRecipeInput;

function coveredFieldWithRock() {
  for (let n = 0; n < 50; n += 1) {
    const { map } = runBoardPipeline(COVERED, {
      boardId: COVERED.id,
      seed: `covered-${n}`,
      game: testGame(),
    });
    const field = boardFieldOf(map);
    const rock = field.tokens.find(({ key }) => key === HEXOBJECT_KEYS.ROCK);
    const behind = rock && hexInDirection(rock.at, 0);
    const from = rock && hexInDirection(rock.at, 3);
    const free = (hex: typeof behind) =>
      !!hex &&
      field.cells[`${hex.columnIndex}:${hex.rowIndex}`] !== undefined &&
      !field.tokens.some(
        (t) => t.at.columnIndex === hex.columnIndex && t.at.rowIndex === hex.rowIndex,
      );
    if (rock && free(behind) && free(from)) return { field, rock, from: from! };
  }
  throw new Error('no covered field with a free rock');
}

describe('REQ-BT-12 a content token type with a battle capability works by data alone', () => {
  it.skip('REQ-BT-12 a recipe puts rock and pillars on the field and the battle reads their capabilities', () => {
    const { field, rock, from } = coveredFieldWithRock();
    const pillar = field.tokens.find(
      ({ key, at }) => key === HEXOBJECT_KEYS.STONE_WALL && battleDistance(at, BATTLE_CENTRE) < 4,
    );
    const far = Object.keys(field.cells)
      .map(parseCoordinateKey)
      .find(
        (hex) =>
          battleDistance(hex, from) > 3 &&
          isPassableHex(
            { field, creatures: [] } satisfies import('./battle-board').ProjectedBoard,
            hex,
          ),
      );
    const battle = giveTurn(
      testBattleStart({
        id: 'b1',
        seed: 'covered',
        field,
        creatures: [hero(from, { force: 2 }), skeleton('s1', far!)],
        tokenSecret: TEST_TOKEN_SECRET,
      }).battle,
      ['hero', 's1'],
    );
    if (pillar) expect(isPassableHex(battle, pillar.at)).toBe(false);
    expect(pushableAt(battle, rock.at)?.id).toBe(rock.id);
    const opened = heroDoes(battle, { kind: 'push', targetId: rock.id }, 'hero', 1_000).battle;
    const pushed = heroDoes(
      opened,
      { kind: 'answer-task', option: rightAnswer(opened) },
      'hero',
      2_000,
    );
    expect(eventTypes(pushed.events)).toContain('DISPLACED');
    const moved = fieldOf(pushed.battle).tokens.find(({ id }) => id === rock.id)!;
    expect(moved.at).toEqual(hexInDirection(rock.at, directionIndex(from, rock.at)));
  });

  describe('a capability added in content only', () => {
    const hand = (CONTENT as Record<string, { battle?: BattleCapabilities }>)[HEXOBJECT_KEYS.HAND];
    afterEach(() => {
      delete hand.battle;
    });

    it('REQ-BT-12 a token type that gains hazard in content cuts like a saw', () => {
      const at = { columnIndex: 10, rowIndex: 8 };
      const battle = battleWith([
        hero(BATTLE_CENTRE),
        skeleton('s1', { columnIndex: 6, rowIndex: 8 }),
      ]);
      {
        const field = fieldOf(battle);
        field.tokens.push({ id: 'hand-1', key: HEXOBJECT_KEYS.HAND, at });
        setField(battle, field);
      }
      giveTurn(battle, ['hero', 's1']);
      const plain = heroDoes(reloadedBattle(battle), { kind: 'move', hex: at }, 'hero', 1_000);
      expect(plain.battle.task).toBeUndefined();
      expect(eventTypes(plain.events)).toContain('CREATURE_MOVED');

      hand.battle = { hazard: true };
      const cut = heroDoes(reloadedBattle(battle), { kind: 'move', hex: at }, 'hero', 1_000);
      expect(cut.battle.task?.kind).toBe('saw');
      expect(eventTypes(cut.events)).toEqual(
        eventTypes(
          heroDoes(
            giveTurn(
              battleWith(
                [hero(BATTLE_CENTRE), skeleton('s1', { columnIndex: 6, rowIndex: 8 })],
                hexagonBoard(3, { '10:8': 'saw' }),
              ),
              ['hero', 's1'],
            ),
            { kind: 'move', hex: at },
            'hero',
            1_000,
          ).events,
        ),
      );
      expect(contentKey('saw')).toBe('saw');
    });
  });
});

describe('REQ-BT-13 the battlefield recipe holds the visible battle area', () => {
  it('REQ-BT-13 each biome reads its visible area from its recipe and the area fits the frame', () => {
    for (const biome of Object.keys(BATTLEFIELD_BIOMES) as BattlefieldBiome[]) {
      const recipe = RecipeSchema.parse(BATTLEFIELD_BIOMES[biome]);
      const area = battlefieldVisibleArea(biome);
      expect(area).toEqual(recipe.visibleArea);
      expect(area.columns).toBeLessThanOrEqual(recipe.frame.columns);
      expect(area.rows).toBeLessThanOrEqual(recipe.frame.rows);
    }
    expect(battlefieldVisibleArea('crypt')).toEqual({ columns: 13, rows: 11 });
  });

  it('REQ-BT-13 a visible area larger than the frame fails the recipe', () => {
    const result = RecipeSchema.safeParse({
      ...BATTLEFIELD_CRYPT_MODEL,
      visibleArea: { columns: 19, rows: 11 },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map(({ path }) => path.join('.'))).toContain('visibleArea');
  });

  it('REQ-BT-13 web code keeps no battle area table of its own', () => {
    expect(offenders(WEB, /\bBATTLE_AREAS\b|columns:\s*13,\s*rows:\s*11/, [])).toEqual([]);
  });
});

describe('REQ-BT-14 the push weight of a token is content data', () => {
  const tree = (CONTENT as Record<string, { battle?: BattleCapabilities }>)[HEXOBJECT_KEYS.TREE];
  afterEach(() => {
    delete tree.battle;
  });

  function treeScene(force: number) {
    const at = { columnIndex: 10, rowIndex: 8 };
    const battle = battleWith([
      hero(BATTLE_CENTRE, { force }),
      skeleton('s1', { columnIndex: 6, rowIndex: 8 }),
    ]);
    {
      const field = fieldOf(battle);
      field.tokens.push({ id: 'tree-1', key: HEXOBJECT_KEYS.TREE, at });
      setField(battle, field);
    }
    return giveTurn(battle, ['hero', 's1']);
  }

  it('REQ-BT-14 battle rules hold no boulder weight and the rock weighs 2 in content', () => {
    expect(Object.keys(BATTLE_RULES)).not.toContain('boulderWeight');
    expect(pushWeightOf({ key: HEXOBJECT_KEYS.ROCK })).toBe(2);
    expect(pushWeightOf({ key: HEXOBJECT_KEYS.STONE_WALL })).toBeNull();
  });

  it('REQ-BT-14 a token type pushes with the weight its content gives', () => {
    expect(rejectionOf(heroDoes(treeScene(9), { kind: 'push', targetId: 'tree-1' }).events)).toBe(
      'NOT_AN_ENEMY',
    );
    tree.battle = { pushable: { weight: 3 } };
    expect(rejectionOf(heroDoes(treeScene(2), { kind: 'push', targetId: 'tree-1' }).events)).toBe(
      'TOO_HEAVY',
    );
    const opened = heroDoes(treeScene(3), { kind: 'push', targetId: 'tree-1' }, 'hero', 1_000);
    expect(opened.battle.task?.kind).toBe('push');
  });
});
