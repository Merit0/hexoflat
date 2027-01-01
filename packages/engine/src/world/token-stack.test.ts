import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import type * as ContentMap from '../content/content-map';
import { contentKey } from '../content/content-keys';
import { applyEffectsCommand } from '../effects/apply-effects';
import type { Effect } from '../effects/registry';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { parseCoordinateKey } from '../utils/hex-utils';
import { croupierOf, GameBoards } from './game-boards';
import { productionGame, testBoard, testGame } from './game-boards-test-setup';
import { accessibleTokenOf, isCovered, tokenAtHex } from './token-commands';
import { TokenStateRefusedError } from './token-mutation';

vi.mock('../content/content-map', async (importOriginal) => {
  const { CONTENT, ...rest } = await importOriginal<typeof ContentMap>();
  const plate = {
    ...CONTENT.coins,
    hexobjectKey: 'test-plate',
    actorStands: true,
    collision: 'none',
    stack: { max: 3 },
  };
  const statue = { ...CONTENT['homeland-gate'], hexobjectKey: 'test-statue', stack: { max: 2 } };
  return {
    ...rest,
    CONTENT: { ...CONTENT, 'test-plate': plate, 'test-statue': statue },
  };
});

const AT = parseCoordinateKey('1:1');
const ASIDE = parseCoordinateKey('2:2');
const TAKEN = { kind: 'REFUSED', code: 'TOKEN_CELL_TAKEN' };
const PLACED = { kind: 'PLACED' };

const token = (id: string, kind: string): THexobject =>
  HexObjectFactory.create(id, contentKey(kind));
const hidden = (id: string, kind: string): THexobject => ({ ...token(id, kind), concealed: true });

function board(game: GameBoards = testGame()) {
  const map = testBoard({ width: 4, height: 4 }, game);
  const croupier = croupierOf(map);
  const put = (held: THexobject, at = AT) => croupier.placeToken(map, at, held);
  const putHero = (id: string, at = AT) => croupier.restoreToken(map, at, token(id, 'hero'));
  const fill = (kind: string, count: number, at = AT) =>
    Array.from({ length: count }, (_, index) => {
      const id = `${kind}-${at.columnIndex}-${index}`;
      expect(put(token(id, kind), at)).toEqual(PLACED);
      return id;
    });
  const ids = (at = AT) => game.tokens.stackAt(map, at).map(({ id }) => id);
  const state = () =>
    structuredClone({
      here: game.tokens.stackAt(map, AT),
      aside: game.tokens.stackAt(map, ASIDE),
      events: game.tokenEvents.peek(),
      serial: game.croupier.nextTokenSerial,
    });
  const change = (id: string, next: object) =>
    croupier.changeTokenState(map, id, { ...game.tokens.get(id)!, ...next });
  const top = (id: string) => accessibleTokenOf(map, id)?.id ?? null;
  return { map, croupier, put, putHero, fill, ids, state, change, top };
}

const STACKABLE = [
  { kind: 'boulder', max: 5 },
  { kind: 'test-plate', max: 3 },
  { kind: 'test-statue', max: 2 },
];

describe('REQ-TF-068 REQ-TF-069 REQ-TF-080 a declared kind stacks up to its maximum', () => {
  it.each(STACKABLE)('REQ-TF-080 $max open $kind tokens lie on one cell', ({ kind, max }) => {
    const { fill, ids, state, put } = board();
    const placed = fill(kind, max);
    const before = state();

    expect(put(token('one-more', kind))).toEqual(TAKEN);

    expect(ids()).toEqual(placed);
    expect(new Set(placed).size).toBe(max);
    expect(state()).toEqual(before);
  });

  it('REQ-TF-068 the production game holds five boulders and refuses the sixth', () => {
    const { map, croupier, ids } = board(productionGame());
    const place = () =>
      croupier.placeNewToken(map, AT, (id) => HexObjectFactory.create(id, 'boulder'));

    const results = Array.from({ length: 6 }, () => place());

    expect(results.map(({ kind }) => kind)).toEqual([
      'PLACED',
      'PLACED',
      'PLACED',
      'PLACED',
      'PLACED',
      'REFUSED',
    ]);
    expect(ids()).toEqual(['play:t1', 'play:t2', 'play:t3', 'play:t4', 'play:t5']);
    expect(croupier.nextTokenSerial).toBe(6);
  });

  it.each(['tree', 'homeland-gate', 'coins', 'chest'])(
    'REQ-TF-066 a second %s without a declaration is refused',
    (kind) => {
      const { fill, put } = board();
      fill(kind, 1);

      expect(put(token('second', kind))).toEqual(TAKEN);
    },
  );

  it('REQ-TF-069 a move fills the stack and a move onto a full stack changes nothing', () => {
    const { map, croupier, fill, ids, state } = board();
    const here = fill('boulder', 4);
    const [first, second] = fill('boulder', 2, ASIDE);

    expect(croupier.moveToken(map, first, AT)).toEqual(PLACED);
    const full = state();

    expect(croupier.moveToken(map, second, AT)).toEqual(TAKEN);
    expect(state()).toEqual(full);
    expect(ids()).toEqual([...here, first]);
    expect(croupier.moveToken(map, here[0], AT)).toEqual(PLACED);
  });

  it('REQ-TF-069 a hidden boulder takes no place but cannot appear in a full stack', () => {
    const { put, fill, change, state, ids } = board();
    put(hidden('secret', 'boulder'));
    const open = fill('boulder', 5);
    const full = state();

    expect(() => change('secret', { concealed: undefined })).toThrow(TokenStateRefusedError);
    expect(state()).toEqual(full);

    const { change: reveal, put: lay, fill: add, ids: shown } = board();
    lay(hidden('secret', 'boulder'));
    add('boulder', 4);
    reveal('secret', { concealed: undefined });
    expect(shown()).toHaveLength(5);
    expect(ids()).toEqual(['secret', ...open]);
  });
});

describe('REQ-TF-070 REQ-TF-071 other tokens keep their rules', () => {
  const KINDS = ['boulder', 'test-plate', 'test-statue', 'tree', 'coins', 'homeland-gate'];
  const PAIRS = KINDS.flatMap((a) => KINDS.filter((b) => b !== a).map((b) => ({ a, b })));

  it.each(PAIRS)('REQ-TF-070 $b on $a is refused in both orders', ({ a, b }) => {
    const { put } = board();
    put(token('lower', a));

    expect(put(token('upper', b))).toEqual(TAKEN);
  });

  it('REQ-TF-070 a foreign token enters no full or partial stack', () => {
    const { fill, put } = board();
    fill('boulder', 3);

    expect(put(token('tree', 'tree'))).toEqual(TAKEN);
  });

  it.each(['hero first', 'plates first'])(
    'REQ-TF-071 a hero stands on a stack of open plates, %s',
    (order) => {
      const { putHero, fill, ids, top } = board();
      if (order === 'hero first') putHero('hero-1');
      const plates = fill('test-plate', 2);
      if (order !== 'hero first') expect(putHero('hero-1')).toEqual(PLACED);

      expect(ids()).toHaveLength(3);
      expect(plates.map(top)).toEqual([plates[1], plates[1]]);
      expect(top('hero-1')).toBe('hero-1');
    },
  );

  it('REQ-TF-071 a hero does not enter solid boulders and two heroes share no cell', () => {
    const { fill, putHero } = board();
    fill('boulder', 2);
    putHero('hero-1', ASIDE);

    expect(putHero('hero-2')).toEqual(TAKEN);
    expect(putHero('hero-2', ASIDE)).toEqual(TAKEN);
  });

  it('REQ-TF-071 any token covers a hidden one and nothing hides above an open one', () => {
    const { put } = board();
    put(hidden('secret', 'chest'));

    expect(put(token('cover', 'boulder'))).toEqual(PLACED);
    expect(put(hidden('late', 'boulder'))).toEqual(TAKEN);
  });
});

describe('REQ-TF-073 REQ-TF-076 the top token of a stack', () => {
  it('REQ-TF-073 the placement order names the top, not the id', () => {
    const { map, croupier, fill, top } = board();
    const boulders = fill('boulder', 3);
    expect(boulders.map(top)).toEqual(Array(3).fill(boulders[2]));

    croupier.moveToken(map, boulders[0], ASIDE);
    croupier.moveToken(map, boulders[0], AT);

    expect(boulders.map(top)).toEqual(Array(3).fill(boulders[0]));
    expect(tokenAtHex(map, AT)?.id).toBe(boulders[0]);
  });

  it('REQ-TF-073 a hidden or missing token has no answer and is never the answer', () => {
    const { put, top } = board();
    put(hidden('secret', 'boulder'));
    put(token('open', 'boulder'));

    expect([top('secret'), top('nobody'), top('open')]).toEqual([null, null, 'open']);
  });

  it('REQ-TF-073 only a token under an open one of its stack is covered', () => {
    const { map, put, fill } = board();
    put(hidden('secret', 'boulder'));
    const boulders = fill('boulder', 3);

    const covered = ['secret', 'nobody', ...boulders].filter((id) => isCovered(map, id));

    expect(covered).toEqual(boulders.slice(0, 2));
  });

  it('REQ-TF-076 a removal takes one token and the next one becomes the top', () => {
    const { map, croupier, fill, ids, change, top, state } = board();
    const boulders = fill('boulder', 5);
    const before = state().here;
    change(boulders[1], { quantity: 9 });
    const changed = state().here;
    expect([changed[0], changed[2]]).toEqual([before[0], before[2]]);
    expect(changed[1]).toMatchObject({ quantity: 9 });

    croupier.removeToken(map, boulders[4]);

    expect(ids()).toEqual(boulders.slice(0, 4));
    expect(top(boulders[0])).toBe(boulders[3]);
    expect(state().here).toEqual(changed.slice(0, 4));
  });
});

describe('REQ-TF-071 the effects of a hidden object and a stacked cover', () => {
  const run = (setup: ReturnType<typeof board>, effectId: Effect['effectId']) =>
    applyEffectsCommand(
      { map: setup.map, heroes: {} },
      { type: 'APPLY_EFFECTS', payload: { effects: [{ effectId, target: AT }] } },
    ).events;

  function covered(count: number) {
    const setup = board();
    setup.put(hidden('secret', 'chest'));
    return { ...setup, covers: setup.fill('boulder', count) };
  }

  it('REQ-TF-071 one cover goes away as before', () => {
    const setup = covered(1);

    expect(run(setup, 'reveal-object')).toHaveLength(1);
    expect(tokenAtHex(setup.map, AT)?.id).toBe('secret');
  });

  it('REQ-TF-071 a cover of two boulders stays whole and the object stays hidden', () => {
    const setup = covered(2);
    const before = setup.state();

    expect(run(setup, 'reveal-object')).toEqual([]);

    expect(setup.state()).toEqual(before);
  });

  it('REQ-TF-076 remove-object takes only the top of a stacked cover', () => {
    const setup = covered(3);

    run(setup, 'remove-object');

    expect(setup.ids()).toEqual(['secret', ...setup.covers.slice(0, 2)]);
  });
});

it('REQ-TF-080 REQ-TF-081 the stack rule names no token kind, resource or combat code', () => {
  const source = readFileSync(new URL('./token-stack.ts', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/from '([^']+)'/g)].map(([, path]) => path);

  expect(imports).toEqual([
    '../abstraction/hexobject-abstraction',
    '../content/content-accessors',
    './actor-stand',
  ]);
  expect(source).not.toMatch(/RESOURCE|boulder|tree|mountain|HEXOBJECT_KEYS/i);
});
