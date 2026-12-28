import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import {
  EHexobjectGroup,
  type IBaseHexobject,
  type IConstruction,
  type ICreature,
  type IEquipment,
  type IResource,
  type ITool,
  type THexobject,
} from '../abstraction/hexobject-abstraction';
import { CONTENT } from '../content/content-map';
import type {
  constructionSchema,
  creatureSchema,
  equipmentSchema,
  resourceSchema,
  toolSchema,
} from '../content/content-schema';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { testItemToken } from '../tokens/item-token-test-setup';
import { productionGame, testBoard } from './game-boards-test-setup';
import { croupierOf, GameBoards } from './game-boards';
import { hydrateToken } from './hydrate-token';
import { restoreStacks } from './restore-placement';
import { refuseMissingCell } from './saved-board';
import { GROUP_STATE, savedTokenOf, savedTokenSchema, TOKEN_STATE } from './token-state';

const KEYS = (Object.keys(CONTENT) as THexobjectKey[]).sort();
const SQUAD = KEYS.find((key) => {
  const content = CONTENT[key];
  return content.groupType === EHexobjectGroup.CREATURE && !!content.creature.squad;
})!;

const stored = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const restored = (saved: unknown): THexobject =>
  hydrateToken(savedTokenSchema.parse(stored(saved)));
const reloaded = (token: THexobject): THexobject => restored(savedTokenOf(token));
const plain = (token: THexobject) => stored(token) as Record<string, unknown>;

const chest = {
  id: 'chest:1',
  kind: 'chest',
  at: { q: 1, r: -2 },
  contents: [[{ itemKey: 'coins', amount: 4, guaranteed: true }]],
  status: 'full',
};

interface StateCase {
  readonly kind: THexobjectKey;
  readonly group?: Exclude<EHexobjectGroup, EHexobjectGroup.HERO>;
  readonly field: string;
  readonly value: unknown;
}

const BASE_CASES: readonly StateCase[] = [
  { kind: 'rock', field: 'quantity', value: 3 },
  { kind: 'grave', field: 'container', value: chest },
  { kind: 'axe', field: 'token', value: testItemToken('hero-1', 'item-1', 'axe') },
  { kind: 'rock', field: 'concealed', value: true },
];

const GROUP_CASES: readonly StateCase[] = [
  { kind: 'rock', group: EHexobjectGroup.RESOURCE, field: 'isAvailable', value: false },
  { kind: 'tree', group: EHexobjectGroup.RESOURCE, field: 'regrowMs', value: 7 },
  { kind: 'tree', group: EHexobjectGroup.RESOURCE, field: 'regrowAt', value: 1234 },
  { kind: 'rock', group: EHexobjectGroup.RESOURCE, field: 'amount', value: 7 },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'hp', value: 1.5 },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'hpMax', value: 9.5 },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'attack', value: 11 },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'faction', value: 'friendly' },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'visionRange', value: 6 },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'scouted', value: true },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'attempts', value: 2 },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'guards', value: 'chest:1' },
  { kind: 'axe', group: EHexobjectGroup.TOOL, field: 'durability', value: 12.5 },
  { kind: 'axe', group: EHexobjectGroup.TOOL, field: 'durabilityMax', value: 80 },
  { kind: 'cave-exit', group: EHexobjectGroup.CONSTRUCTION, field: 'integrity', value: 41 },
  { kind: 'delve-descent', group: EHexobjectGroup.CONSTRUCTION, field: 'isLocked', value: true },
  {
    kind: 'cave-entrance',
    group: EHexobjectGroup.CONSTRUCTION,
    field: 'delveProfileId',
    value: 'silesia-cave-north',
  },
  {
    kind: 'homeland-gate',
    group: EHexobjectGroup.CONSTRUCTION,
    field: 'transitionBoard',
    value: 'silesia-north',
  },
  {
    kind: 'homeland-gate',
    group: EHexobjectGroup.CONSTRUCTION,
    field: 'transitionCrossesDimension',
    value: true,
  },
  { kind: 'sword', group: EHexobjectGroup.EQUIPMENT, field: 'durability', value: 5 },
  { kind: 'sword', group: EHexobjectGroup.EQUIPMENT, field: 'durabilityMax', value: 60 },
];
const CASES = [...BASE_CASES, ...GROUP_CASES];

function edited(
  { kind, group, field }: Pick<StateCase, 'kind' | 'group' | 'field'>,
  value: unknown,
) {
  const token = plain(HexObjectFactory.create('play:t1', kind));
  const target = group ? (token[group] as Record<string, unknown>) : token;
  target[field] = value;
  return token;
}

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

    expect(CASES.map(({ group, field }) => (group ? `${group}.${field}` : field)).sort()).toEqual(
      declared.sort(),
    );
  });

  it('REQ-TF-014 every token field belongs to content or to the saved state', () => {
    type StateOf<G extends keyof typeof GROUP_STATE> = z.infer<(typeof GROUP_STATE)[G]>;
    type Unowned<T, Content, State> = Exclude<keyof T, keyof Content | keyof State>;

    expectTypeOf<
      Unowned<IResource, z.infer<typeof resourceSchema>, StateOf<EHexobjectGroup.RESOURCE>>
    >().toBeNever();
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
    expectTypeOf<StateOf<EHexobjectGroup.RESOURCE>>().toExtend<Partial<IResource>>();
    expectTypeOf<StateOf<EHexobjectGroup.CREATURE>>().toExtend<Partial<ICreature>>();
    expectTypeOf<StateOf<EHexobjectGroup.CONSTRUCTION>>().toExtend<Partial<IConstruction>>();
  });
});

describe('REQ-TF-012 REQ-TF-020 the state of a token survives a save and a load', () => {
  it.each(CASES)('REQ-TF-012 $kind keeps $group $field', (row) => {
    const token = restored(edited(row, row.value));

    const once = reloaded(token);

    expect(fieldOf(token, row)).toEqual(row.value);
    expect(plain(once)).toEqual(plain(token));
    expect(savedTokenOf(reloaded(once))).toEqual(savedTokenOf(token));
  });

  it.each(KEYS)('REQ-TF-016 REQ-TF-020 a new %s comes back the same', (key) => {
    const token = HexObjectFactory.create('play:t1', key);

    expect(plain(reloaded(token))).toEqual(plain(token));
    expect(savedTokenOf(reloaded(token))).toEqual(savedTokenOf(token));
  });

  it('REQ-TF-012 null in regrowMs and regrowAt is a value, not a gap', () => {
    const token = restored({
      ...edited({ kind: 'tree', group: EHexobjectGroup.RESOURCE, field: 'regrowMs' }, null),
    });

    expect(plain(reloaded(token)).resource).toMatchObject({ regrowMs: null });
  });

  it('REQ-TF-012 health is rounded once and then stays', () => {
    const row = { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'hp' } as const;
    const first = restored(edited(row, 2.449));

    expect(plain(first).creature).toMatchObject({ hp: 2.4 });
    expect(plain(reloaded(first))).toEqual(plain(first));
  });

  it('REQ-TF-020 tokens of one kind keep their own state, id and place in the stack', () => {
    const at = { columnIndex: 1, rowIndex: 1 };
    const rock = (id: string, amount: number, hidden: boolean) =>
      restored({
        ...edited({ kind: 'rock', group: EHexobjectGroup.RESOURCE, field: 'amount' }, amount),
        id,
        ...(hidden ? { concealed: true } : {}),
      });
    const map = testBoard({ width: 3, height: 3 }, productionGame());
    const saved = [rock('play:t1', 3, true), rock('play:t2', 5, true), rock('play:t3', 8, false)];

    restoreStacks(map, [{ at, tokens: saved.map(reloaded) }], refuseMissingCell);
    croupierOf(map).changeTokenState(map, rock('play:t2', 1, true));

    const stack = GameBoards.ofBoard(map).tokens.stackAt(map, at);
    expect(stack.map(plain)).toEqual(
      [saved[0], rock('play:t2', 1, true), saved[2]].map((token) => plain(token)),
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
  it('REQ-TF-013 a saved rock holds its state and the fields that placement-v1 requires', () => {
    expect(savedTokenOf(HexObjectFactory.create('play:t1', 'rock'))).toEqual({
      id: 'play:t1',
      hexobjectKey: 'rock',
      groupType: 'resource',
      isInteractable: true,
      collision: 'solid',
      resource: { isAvailable: true, amount: 10000, regrowMs: null, regrowAt: null },
    });
  });

  it('REQ-TF-013 REQ-TF-019 copies of content properties are read and never applied', () => {
    const old = {
      ...plain(HexObjectFactory.create('play:t1', 'rock')),
      isInteractable: false,
      collision: 'none',
      spritePath: '/old.png',
      description: 'old',
      resource: { isAvailable: false, amount: 4, maxAmount: 1, traits: { cuttable: true } },
    };

    const token = restored(old);

    const expected = plain(HexObjectFactory.create('play:t1', 'rock'));
    expect(plain(token)).toEqual({
      ...expected,
      resource: { ...(expected.resource as object), isAvailable: false, amount: 4 },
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
  const rock = plain(HexObjectFactory.create('play:t1', 'rock'));
  const resource = rock.resource as object;
  const item = testItemToken('hero-1', 'item-1', 'axe')!;

  it.each([
    { damage: 'an unknown field', saved: { ...rock, reverse: { outcome: 'cave' } } },
    { damage: 'a field named constructor', saved: { ...rock, constructor: 'x' } },
    { damage: 'an unknown group field', saved: { ...rock, resource: { ...resource, wear: 1 } } },
    { damage: 'a content field that a token never has', saved: { ...rock, title: 'Rock' } },
    { damage: 'an id inside the state', saved: { ...rock, resource: { ...resource, id: 'x' } } },
    { damage: 'state of another group', saved: { ...rock, creature: { hp: 3 } } },
    { damage: 'another group', saved: { ...rock, groupType: 'loot' } },
    { damage: 'an unknown kind', saved: { ...rock, hexobjectKey: 'no-such-kind' } },
    { damage: 'an empty id', saved: { ...rock, id: '' } },
    { damage: 'no id', saved: { ...rock, id: undefined } },
    { damage: 'a group state that is no object', saved: { ...rock, resource: 'gone' } },
    { damage: 'a fractional quantity', saved: { ...rock, quantity: 1.5 } },
    { damage: 'an item token of another kind', saved: { ...rock, token: item } },
    {
      damage: 'a container with an unknown field',
      saved: { ...rock, container: { ...chest, x: 1 } },
    },
    {
      damage: 'a drop with an unknown field',
      saved: {
        ...rock,
        container: { ...chest, contents: [[{ ...chest.contents[0][0], cursed: true }]] },
      },
    },
  ])('REQ-TF-017 $damage', ({ saved }) => {
    expect(savedTokenSchema.safeParse(stored(saved)).success).toBe(false);
  });

  it.each(CASES)('REQ-TF-017 a wrong type of $field on $kind', (row) => {
    expect(savedTokenSchema.safeParse(edited(row, { wrong: 'type' })).success).toBe(false);
  });

  it('REQ-TF-017 squad state on a creature without a squad', () => {
    const lone = KEYS.find((key) => {
      const content = CONTENT[key];
      return content.groupType === EHexobjectGroup.CREATURE && !content.creature.squad;
    })!;
    const field = { kind: lone, group: EHexobjectGroup.CREATURE, field: 'scouted' } as const;

    expect(savedTokenSchema.safeParse(edited(field, true)).success).toBe(false);
  });

  it('REQ-TF-012 a token with a field outside the schema is not saved in silence', () => {
    const token = Object.assign(HexObjectFactory.create('play:t1', 'rock'), { reverse: 'cave' });

    expect(() => savedTokenOf(token)).toThrow(/reverse/);
  });
});
