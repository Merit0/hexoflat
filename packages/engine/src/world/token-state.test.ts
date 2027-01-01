import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { z } from 'zod';
import {
  EHexobjectGroup,
  type IBaseHexobject,
  type IConstruction,
  type ICreature,
  type IEquipment,
  type ITool,
  type THexobject,
} from '../abstraction/hexobject-abstraction';
import { CONTENT } from '../content/content-map';
import type * as ContentMap from '../content/content-map';
import type {
  constructionSchema,
  creatureSchema,
  equipmentSchema,
  toolSchema,
} from '../content/content-schema';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { testItemToken } from '../tokens/item-token-test-setup';
import { productionGame, testBoard } from './game-boards-test-setup';
import { croupierOf, GameBoards } from './game-boards';
import { hydrateToken } from './hydrate-token';
import { restoreStacks } from './restore-placement';
import { refuseMissingCell } from './saved-board';
import {
  chest,
  edited,
  plain,
  SQUAD,
  STATE_CASES,
  stored,
  TOKEN_KEYS,
  type StateCase,
} from './token-state-test-setup';
import { GROUP_STATE, savedTokenOf, savedTokenSchema, TOKEN_STATE } from './token-state';

vi.mock('../content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithEgg } = await import('./two-sided-test-setup');
  return { ...original, CONTENT: contentWithEgg(original.CONTENT) };
});

const restored = (saved: unknown): THexobject =>
  hydrateToken(savedTokenSchema.parse(stored(saved)));
const reloaded = (token: THexobject): THexobject => restored(savedTokenOf(token));

const fieldOf = (token: THexobject, { group, field }: StateCase) => {
  const source = plain(token);
  return group ? (source[group] as Record<string, unknown>)[field] : source[field];
};

describe('REQ-TF-011 one schema owns the saved state of a token', () => {
  it('REQ-TF-011 REQ-TF-015 every field of the schema has a round trip case', () => {
    const declared = [
      ...Object.keys(TOKEN_STATE),
      ...Object.entries(GROUP_STATE).flatMap(([group, { shape }]) =>
        Object.keys(shape).map((field) => `${group}.${field}`),
      ),
    ];

    expect(
      STATE_CASES.map(({ group, field }) => (group ? `${group}.${field}` : field)).sort(),
    ).toEqual(declared.sort());
  });

  it('REQ-TF-014 every token field belongs to content or to the saved state', () => {
    type StateOf<G extends keyof typeof GROUP_STATE> = z.infer<(typeof GROUP_STATE)[G]>;
    type Unowned<T, Content, State> = Exclude<keyof T, keyof Content | keyof State>;

    expectTypeOf<
      Unowned<ICreature, z.infer<typeof creatureSchema>, StateOf<EHexobjectGroup.CREATURE>>
    >().toBeNever();
    expectTypeOf<
      Unowned<ITool, z.infer<typeof toolSchema>, StateOf<EHexobjectGroup.TOOL>>
    >().toBeNever();
    expectTypeOf<
      Unowned<
        IConstruction,
        z.infer<typeof constructionSchema>,
        StateOf<EHexobjectGroup.CONSTRUCTION>
      >
    >().toBeNever();
    expectTypeOf<
      Unowned<IEquipment, z.infer<typeof equipmentSchema>, StateOf<EHexobjectGroup.EQUIPMENT>>
    >().toEqualTypeOf<'shields'>();
    expectTypeOf<keyof typeof TOKEN_STATE>().toExtend<keyof IBaseHexobject>();
    expectTypeOf<StateOf<EHexobjectGroup.CREATURE>>().toExtend<Partial<ICreature>>();
    expectTypeOf<StateOf<EHexobjectGroup.CONSTRUCTION>>().toExtend<Partial<IConstruction>>();
  });
});

describe('REQ-TF-012 REQ-TF-020 the state of a token survives a save and a load', () => {
  it.each(STATE_CASES)('REQ-TF-012 $kind keeps $group $field', (row) => {
    const token = restored(edited(row, row.value));

    const once = reloaded(token);

    expect(fieldOf(token, row)).toEqual(row.value);
    expect(plain(once)).toEqual(plain(token));
    expect(savedTokenOf(reloaded(once))).toEqual(savedTokenOf(token));
  });

  it.each(TOKEN_KEYS)('REQ-TF-016 REQ-TF-020 a new %s comes back the same', (key) => {
    const token = HexObjectFactory.create('play:t1', key);

    expect(plain(reloaded(token))).toEqual(plain(token));
    expect(savedTokenOf(reloaded(token))).toEqual(savedTokenOf(token));
  });

  it('REQ-TF-012 health is rounded once and then stays', () => {
    const row = { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'hp' } as const;
    const first = restored(edited(row, 2.449));

    expect(plain(first).creature).toMatchObject({ hp: 2.4 });
    expect(plain(reloaded(first))).toEqual(plain(first));
  });

  it('REQ-TF-020 tokens of one kind keep their own state, id and place in the stack', () => {
    const at = { columnIndex: 1, rowIndex: 1 };
    const boulder = (id: string, quantity: number, hidden: boolean) =>
      restored({
        ...edited({ kind: 'boulder', field: 'quantity' }, quantity),
        id,
        ...(hidden ? { concealed: true } : {}),
      });
    const map = testBoard({ width: 3, height: 3 }, productionGame());
    const saved = [
      boulder('play:t1', 3, true),
      boulder('play:t2', 5, true),
      boulder('play:t3', 8, false),
    ];

    restoreStacks(map, [{ at, tokens: saved.map(reloaded) }], refuseMissingCell);
    croupierOf(map).changeTokenState(map, 'play:t2', boulder('play:t2', 1, true));

    const stack = GameBoards.ofBoard(map).tokens.stackAt(map, at);
    expect(stack.map(plain)).toEqual(
      [saved[0], boulder('play:t2', 1, true), saved[2]].map((token) => plain(token)),
    );
  });

  it('REQ-TF-016 both discs of a hero portal keep their ids', () => {
    const game = productionGame();
    const [here, there] = ['camp', 'field'].map((id) =>
      testBoard({ id, width: 2, height: 2 }, game),
    );
    const at = { columnIndex: 0, rowIndex: 0 };
    const placed = game.croupier.placeNewPair(
      { board: here, at },
      { board: there, at },
      HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT,
    );
    if (placed.kind === 'REFUSED') throw new Error('REFUSED');

    expect([placed.first, placed.second].map(reloaded).map(plain)).toEqual(
      [placed.first, placed.second].map(plain),
    );
    expect(placed.first.id).not.toBe(placed.second.id);
  });
});

describe('REQ-TF-013 content properties are not saved state', () => {
  it.each(TOKEN_KEYS)('REQ-TM-066 a saved %s holds only its identity and its state', (key) => {
    const { groupType } = CONTENT[key];
    const allowed = ['id', 'hexobjectKey', 'groupType', String(groupType)];

    const saved = savedTokenOf(HexObjectFactory.create('play:t1', key));

    expect([...allowed, ...Object.keys(TOKEN_STATE)]).toEqual(
      expect.arrayContaining(Object.keys(saved)),
    );
  });

  it.each(TOKEN_KEYS)('REQ-TM-067 a loaded %s takes its collision from content', (key) => {
    const token = reloaded(HexObjectFactory.create('play:t1', key));

    expect(token.collision).toBe(CONTENT[key].collision);
  });

  it('REQ-TF-013 a saved boulder holds only the fields that the save requires', () => {
    expect(savedTokenOf(HexObjectFactory.create('play:t1', 'boulder'))).toEqual({
      id: 'play:t1',
      hexobjectKey: 'boulder',
      groupType: 'resource',
      twoSided: { activeFace: 'FRONT' },
    });
  });

  it('REQ-TF-013 REQ-TF-019 copies of content properties are read and never applied', () => {
    const old = {
      ...plain(HexObjectFactory.create('play:t1', 'boulder')),
      collision: 'none',
      spritePath: '/old.png',
      description: 'old',
      quantity: 4,
    };

    const token = restored(old);

    expect(plain(token)).toEqual({
      ...plain(HexObjectFactory.create('play:t1', 'boulder')),
      quantity: 4,
    });
  });

  it('REQ-TF-013 only a chest and a descent own their lock', () => {
    const field = { group: EHexobjectGroup.CONSTRUCTION, field: 'isLocked' } as const;

    expect(plain(restored(edited({ kind: 'cave-exit', ...field }, true))).construction).toEqual(
      expect.objectContaining({ isLocked: false }),
    );
    expect(plain(restored(edited({ kind: 'delve-descent', ...field }, true))).construction).toEqual(
      expect.objectContaining({ isLocked: true }),
    );
  });
});

describe('REQ-TF-017 a damaged state is refused', () => {
  const boulder = plain(HexObjectFactory.create('play:t1', 'boulder'));
  const gate = plain(HexObjectFactory.create('play:t1', 'cave-exit'));
  const construction = gate.construction as object;
  const item = testItemToken('hero-1', 'item-1', 'axe')!;

  it.each([
    { damage: 'an unknown field', saved: { ...boulder, reverse: { outcome: 'cave' } } },
    { damage: 'a field named constructor', saved: { ...boulder, constructor: 'x' } },
    {
      damage: 'an unknown group field',
      saved: { ...gate, construction: { ...construction, wear: 1 } },
    },
    { damage: 'a content field that a token never has', saved: { ...boulder, title: 'Boulder' } },
    {
      damage: 'an id inside the state',
      saved: { ...gate, construction: { ...construction, id: 'x' } },
    },
    { damage: 'state of another group', saved: { ...boulder, creature: { hp: 3 } } },
    { damage: 'another group', saved: { ...boulder, groupType: 'loot' } },
    { damage: 'an unknown kind', saved: { ...boulder, hexobjectKey: 'no-such-kind' } },
    { damage: 'an empty id', saved: { ...boulder, id: '' } },
    { damage: 'no id', saved: { ...boulder, id: undefined } },
    { damage: 'a group state that is no object', saved: { ...gate, construction: 'gone' } },
    { damage: 'a fractional quantity', saved: { ...boulder, quantity: 1.5 } },
    { damage: 'an item token of another kind', saved: { ...boulder, token: item } },
    {
      damage: 'a container with an unknown field',
      saved: { ...boulder, container: { ...chest, x: 1 } },
    },
    {
      damage: 'a drop with an unknown field',
      saved: {
        ...boulder,
        container: { ...chest, contents: [[{ ...chest.contents[0][0], cursed: true }]] },
      },
    },
  ])('REQ-TF-017 $damage', ({ saved }) => {
    expect(savedTokenSchema.safeParse(stored(saved)).success).toBe(false);
  });

  it.each(STATE_CASES)('REQ-TF-017 a wrong type of $field on $kind', (row) => {
    expect(savedTokenSchema.safeParse(edited(row, { wrong: 'type' })).success).toBe(false);
  });

  it('REQ-TF-017 squad state on a creature without a squad', () => {
    const lone = TOKEN_KEYS.find((key) => {
      const content = CONTENT[key];
      return content.groupType === EHexobjectGroup.CREATURE && !content.creature.squad;
    })!;
    const field = { kind: lone, group: EHexobjectGroup.CREATURE, field: 'scouted' } as const;

    expect(savedTokenSchema.safeParse(edited(field, true)).success).toBe(false);
  });

  it('REQ-TF-012 a token with a field outside the schema is not saved in silence', () => {
    const token = Object.assign(HexObjectFactory.create('play:t1', 'boulder'), { reverse: 'cave' });

    expect(() => savedTokenOf(token)).toThrow(/reverse/);
  });
});
