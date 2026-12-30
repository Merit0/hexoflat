import { describe, expect, it, vi } from 'vitest';
import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { CONTENT } from '../content/content-map';
import type * as ContentMap from '../content/content-map';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { testItemToken } from '../tokens/item-token-test-setup';
import { ENABLED_TOKEN_KINDS } from './enabled-token-kinds';
import { croupierOf, GameBoards } from './game-boards';
import { productionGame, testBoard, testGame } from './game-boards-test-setup';
import { hydrateToken } from './hydrate-token';
import { restoreStacks } from './restore-placement';
import { refuseMissingCell } from './saved-board';
import { SaveDocumentInvalidError } from './save-document-error';
import { TokenStateRefusedError } from './token-mutation';
import { chest, edited, plain, SQUAD, STATE_CASES, stored } from './token-state-test-setup';
import { savedTokenOf, savedTokenSchema } from './token-state';

vi.mock('../content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithEgg } = await import('./two-sided-test-setup');
  return { ...original, CONTENT: contentWithEgg(original.CONTENT) };
});

const AT = { columnIndex: 1, rowIndex: 1 };
const LOWER = 'play:t1';
const ID = 'play:t2';
const UPPER = 'play:t3';

type Fields = Record<string, unknown>;

function boardWith(tokens: readonly THexobject[], game: GameBoards = testGame()) {
  const map = testBoard({ width: 3, height: 3 }, game);
  for (const token of tokens)
    expect(croupierOf(map).placeToken(map, AT, token)).toEqual({ kind: 'PLACED' });
  game.tokenEvents.drain();
  return { game, map };
}

function stackOfThree(kind: THexobjectKey, game?: GameBoards) {
  const hidden = (id: string): THexobject => ({
    ...HexObjectFactory.create(id, kind),
    concealed: true,
  });
  return boardWith([hidden(LOWER), hidden(ID), HexObjectFactory.create(UPPER, kind)], game);
}

type Setup = ReturnType<typeof boardWith>;

const stackOf = ({ game, map }: Setup) => game.tokens.stackAt(map, AT);

function stateOf(setup: Setup) {
  const { game } = setup;
  return structuredClone({
    ids: game.tokens.ids(),
    stack: stackOf(setup),
    places: game.tokens.ids().map((id) => game.placedOn(id)),
    events: game.tokenEvents.peek(),
    serial: game.croupier.nextTokenSerial,
  });
}

function change({ map }: Setup, id: string, next: unknown): void {
  croupierOf(map).changeTokenState(map, id, next as THexobject);
}

function refusalOf(run: () => void): TokenStateRefusedError {
  try {
    run();
  } catch (error) {
    if (error instanceof TokenStateRefusedError) return error;
    throw error;
  }
  throw new Error('the state was accepted');
}

function reopened(setup: Setup, game: GameBoards): readonly THexobject[] {
  const map = testBoard({ width: 3, height: 3 }, game);
  const tokens = stackOf(setup).map((token) =>
    hydrateToken(savedTokenSchema.parse(stored(savedTokenOf(token)))),
  );
  restoreStacks(map, [{ at: AT, tokens }], refuseMissingCell);
  return game.tokens.stackAt(map, AT);
}

const disabledKinds = (Object.keys(CONTENT) as THexobjectKey[]).filter(
  (key) => !ENABLED_TOKEN_KINDS.has(key),
);

describe('REQ-TF-025 a state change never brings another token definition', () => {
  it('REQ-TF-025 TF-F14 a boulder that becomes disabled coins is refused before the write', () => {
    const setup = stackOfThree('boulder', productionGame());
    const before = stateOf(setup);

    const refusal = refusalOf(() => change(setup, ID, HexObjectFactory.create(ID, 'coins')));

    expect(refusal.code).toBe('TOKEN_STATE_REFUSED');
    expect(refusal.reasons).toEqual(expect.arrayContaining(['groupType', 'hexobjectKey']));
    expect(stateOf(setup)).toEqual(before);
    expect(plain(reopened(setup, productionGame())[1])).toEqual(plain(before.stack[1]));
  });

  it.each(disabledKinds)('REQ-TF-025 a boulder never becomes the disabled kind %s', (kind) => {
    const setup = stackOfThree('boulder', productionGame());
    const before = stateOf(setup);

    refusalOf(() => change(setup, ID, HexObjectFactory.create(ID, kind)));

    expect(stateOf(setup)).toEqual(before);
  });
});

const boulderWith = (fields: Fields) => (boulder: Fields) => ({ ...boulder, ...fields });
const caveWith = (fields: Fields) => (cave: Fields) => ({
  ...cave,
  construction: { ...(cave.construction as object), ...fields },
});

const REFUSED = [
  { req: '024', what: 'another id', next: boulderWith({ id: 'play:t9' }), reason: 'id' },
  { req: '024', what: 'the id of a neighbour', next: boulderWith({ id: UPPER }), reason: 'id' },
  { req: '024', what: 'an empty id', next: boulderWith({ id: '' }), reason: 'id' },
  {
    req: '024',
    what: 'another enabled kind of the group',
    next: boulderWith({ hexobjectKey: 'tree' }),
    reason: 'hexobjectKey',
  },
  {
    req: '025',
    what: 'an unknown kind',
    next: boulderWith({ hexobjectKey: 'no-such-kind' }),
    reason: 'hexobjectKey',
  },
  {
    req: '024',
    what: 'another group',
    next: boulderWith({ groupType: 'loot' }),
    reason: 'groupType',
  },
  {
    req: '024',
    what: 'another collision',
    next: boulderWith({ collision: 'none' }),
    reason: 'collision',
  },
  {
    req: '024',
    what: 'another interaction flag',
    next: boulderWith({ isInteractable: false }),
    reason: 'isInteractable',
  },
  {
    req: '026',
    what: 'a content property of the group',
    kind: HEXOBJECT_KEYS.CAVE_EXIT,
    next: caveWith({ lootTableId: 'x' }),
    reason: 'construction.lootTableId',
  },
  {
    req: '023',
    what: 'an unknown field',
    next: boulderWith({ reverse: 'cave' }),
    reason: 'reverse',
  },
  {
    req: '023',
    what: 'an unknown group field',
    kind: HEXOBJECT_KEYS.CAVE_EXIT,
    next: caveWith({ wear: 1 }),
    reason: 'construction.wear',
  },
  { req: '023', what: 'a wrong type', next: boulderWith({ quantity: 'two' }), reason: 'quantity' },
  {
    req: '023',
    what: 'a wrong type in the group',
    kind: HEXOBJECT_KEYS.CAVE_EXIT,
    next: caveWith({ integrity: 'x' }),
    reason: 'construction.integrity',
  },
  {
    req: '023',
    what: 'a number that JSON cannot hold',
    kind: HEXOBJECT_KEYS.CAVE_EXIT,
    next: caveWith({ integrity: Number.NaN }),
    reason: 'construction.integrity',
  },
  {
    req: '023',
    what: 'an invalid nested state',
    next: boulderWith({ container: { ...chest, status: 'open' } }),
    reason: 'container.status',
  },
  {
    req: '023',
    what: 'no group state',
    kind: HEXOBJECT_KEYS.CAVE_EXIT,
    next: boulderWith({ construction: undefined }),
    reason: 'construction.integrity',
  },
  {
    req: '029',
    what: 'a gap that a load fills from content',
    kind: HEXOBJECT_KEYS.CAVE_EXIT,
    next: caveWith({ integrity: undefined }),
    reason: 'construction.integrity',
  },
  {
    req: '026',
    what: 'the removed resource state',
    next: boulderWith({ resource: { amount: 1 } }),
    reason: 'resource',
  },
  {
    req: '026',
    what: 'the state of another group',
    next: boulderWith({ creature: { hp: 3 } }),
    reason: 'creature',
  },
  {
    req: '026',
    what: 'the item token of another kind',
    next: boulderWith({ token: testItemToken('hero-1', 'item-1', 'axe') }),
    reason: 'the item token differs from the token kind',
  },
  {
    req: '027',
    what: 'a revealed state under another token',
    kind: HEXOBJECT_KEYS.TREE,
    next: boulderWith({ concealed: undefined }),
    reason: 'TOKEN_CELL_TAKEN',
  },
];

describe('REQ-TF-022 REQ-TF-027 a refused state change changes nothing', () => {
  it.each(REFUSED)('REQ-TF-$req REQ-TF-027 $what is refused', ({ next, reason, kind }) => {
    const setup = stackOfThree(kind ?? 'boulder');
    const live = stackOf(setup)[1];
    const before = stateOf(setup);

    const refusal = refusalOf(() => change(setup, ID, next(plain(live))));

    expect(refusal.reasons).toContain(reason);
    expect(refusal.tokenId).toBe(ID);
    expect(stateOf(setup)).toEqual(before);
    expect(stackOf(setup)[1]).toBe(live);
  });

  it.each(STATE_CASES)('REQ-TF-023 a wrong type of $group $field on $kind is refused', (row) => {
    const setup = boardWith([HexObjectFactory.create(LOWER, row.kind)]);
    const before = stateOf(setup);

    refusalOf(() => change(setup, LOWER, edited(row, { wrong: 'type' })));

    expect(stateOf(setup)).toEqual(before);
  });

  it('REQ-TF-026 squad state on a creature without a squad is refused', () => {
    const lone = (Object.keys(CONTENT) as THexobjectKey[]).find((key) => {
      const content = CONTENT[key];
      return content.groupType === EHexobjectGroup.CREATURE && !content.creature.squad;
    })!;
    const setup = boardWith([HexObjectFactory.create(LOWER, lone)]);
    const row = { kind: lone, group: EHexobjectGroup.CREATURE, field: 'scouted' } as const;

    const refusal = refusalOf(() => change(setup, LOWER, edited(row, true)));

    expect(refusal.reasons).toEqual(['only a squad has squad state']);
  });

  it('REQ-TF-029 a lock that belongs to content is refused', () => {
    const setup = boardWith([HexObjectFactory.create(LOWER, 'cave-exit')]);
    const row = { kind: 'cave-exit', group: EHexobjectGroup.CONSTRUCTION, field: 'isLocked' };

    const refusal = refusalOf(() => change(setup, LOWER, edited(row as never, true)));

    expect(refusal.reasons).toEqual(['construction.isLocked']);
  });

  it('REQ-TF-031 a refusal is no damaged save and names no value of the state', () => {
    const setup = stackOfThree('boulder');
    const secret = {
      ...plain(stackOf(setup)[1]),
      quantity: 'secret-value',
      reverse: 'secret-cave',
    };

    const refusal = refusalOf(() => change(setup, ID, secret));

    expect(refusal).not.toBeInstanceOf(SaveDocumentInvalidError);
    expect(`${refusal.message} ${JSON.stringify(refusal)}`).not.toContain('secret-');
  });
});

describe('REQ-TF-022 nobody writes a placed token past the croupier', () => {
  it('REQ-TF-022 a write into the nested state of a placed token fails and changes nothing', () => {
    const setup = boardWith([
      HexObjectFactory.create(LOWER, 'boulder', { container: structuredClone(chest) }),
    ]);
    const before = stateOf(setup);
    const next = { ...(stackOf(setup)[0] as unknown as Record<string, Fields>) };

    expect(() => (next.container.status = 'open')).toThrow(TypeError);
    expect(() => (next.container.contents as unknown[][])[0].pop()).toThrow(TypeError);

    expect(stateOf(setup)).toEqual(before);
  });

  it('REQ-TF-022 the accepted state shares nothing with the object of the caller', () => {
    const setup = boardWith([HexObjectFactory.create(LOWER, 'boulder')]);
    const next = plain(stackOf(setup)[0]) as Record<string, Fields>;
    next.container = structuredClone(chest);
    change(setup, LOWER, next);
    const before = stateOf(setup);

    next.container.status = 'open';

    expect(stateOf(setup)).toEqual(before);
    expect(() => {
      (stackOf(setup)[0] as unknown as Record<string, Fields>).container.status = 'open';
    }).toThrow(TypeError);
  });

  it('REQ-TF-024 a change of one token leaves its twins and the content as they are', () => {
    const setup = stackOfThree('boulder');
    const [lower, , upper] = stateOf(setup).stack;
    const content = structuredClone(CONTENT.boulder);

    change(setup, ID, boulderWith({ quantity: 5 })(plain(stackOf(setup)[1])));

    expect(stackOf(setup)[0]).toEqual(lower);
    expect(stackOf(setup)[1]).toMatchObject({ id: ID, quantity: 5 });
    expect(stackOf(setup)[2]).toEqual(upper);
    expect(CONTENT.boulder).toEqual(content);
  });
});

describe('REQ-TF-028 REQ-TF-029 an accepted state survives a save and a load', () => {
  it.each(STATE_CASES)('REQ-TF-029 $kind keeps $group $field', (row) => {
    const setup = boardWith([HexObjectFactory.create(LOWER, row.kind)]);
    const live = stackOf(setup)[0];

    change(setup, LOWER, edited(row, row.value));

    expect(stackOf(setup)[0]).toBe(live);
    expect(plain(live)).toEqual(edited(row, row.value));
    expect(setup.game.tokenEvents.drain()).toEqual([
      {
        type: 'TOKEN_STATE_CHANGED',
        payload: {
          tokenId: LOWER,
          boardId: setup.map.id,
          at: AT,
          changed: [row.group ?? row.field],
        },
      },
    ]);
    expect(reopened(setup, testGame()).map(plain)).toEqual([plain(live)]);
  });

  it('REQ-TF-029 health is stored as a load gives it back', () => {
    const setup = boardWith([HexObjectFactory.create(LOWER, SQUAD)]);
    const row = { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'hp' } as const;

    change(setup, LOWER, edited(row, 2.449));

    expect(stackOf(setup)[0]).toMatchObject({ creature: { hp: 2.4 } });
    expect(reopened(setup, testGame()).map(plain)).toEqual(stackOf(setup).map(plain));
  });

  it('REQ-TF-029 state without a content value can be taken away', () => {
    const setup = stackOfThree('boulder');
    change(setup, ID, boulderWith({ quantity: 3 })(plain(stackOf(setup)[1])));

    change(setup, ID, boulderWith({ quantity: undefined })(plain(stackOf(setup)[1])));

    expect(stackOf(setup)[1]).not.toHaveProperty('quantity');
    expect(reopened(setup, testGame()).map(plain)).toEqual(stackOf(setup).map(plain));
  });

  it('REQ-TF-028 a disc of a hero portal changes its state and keeps its pair', () => {
    const game = productionGame();
    const [here, there] = ['camp', 'field'].map((id) =>
      testBoard({ id, width: 2, height: 2 }, game),
    );
    const at = { columnIndex: 0, rowIndex: 0 };
    const pair = game.croupier.placeNewPair(
      { board: here, at },
      { board: there, at },
      HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT,
    );
    if (pair.kind === 'REFUSED') throw new Error('REFUSED');
    const { first, second } = pair;
    const twin = plain(second);

    refusalOf(() => game.croupier.changeTokenState(here, first.id, second));
    game.croupier.changeTokenState(here, first.id, { ...first, quantity: 2 });

    expect(first.quantity).toBe(2);
    expect(plain(second)).toEqual(twin);
    expect([game.placedOn(first.id), game.placedOn(second.id)]).toEqual(['camp', 'field']);
  });
});
