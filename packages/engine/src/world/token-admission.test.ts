import { afterEach, describe, expect, it, vi } from 'vitest';
import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { CONTENT } from '../content/content-map';
import type * as ContentMap from '../content/content-map';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { locationRow } from '../registry/location-key';
import { testItemToken } from '../tokens/item-token-test-setup';
import type { TokenRefusal } from './croupier';
import { croupierOf, type GameBoards } from './game-boards';
import { productionGame, testBoard, testGame } from './game-boards-test-setup';
import { createServerWorldWithoutHero } from './hero-presence-test-setup';
import { HeroPlacementRefusedError, moveHero } from './hero-presence';
import { NO_GEAR } from './hero-sight-test-setup';
import { hydrateToken } from './hydrate-token';
import { restoreStacks } from './restore-placement';
import { refuseMissingCell } from './saved-board';
import { readSaveDocument, SaveDocumentInvalidError } from './save-document-error';
import { layoutOfDrawing, withTokensLaidOut } from './token-layout';
import { TokenStateRefusedError } from './token-mutation';
import { TokenRegistry } from './token-registry';
import {
  chest,
  edited,
  plain,
  SQUAD,
  STATE_CASES,
  stored,
  TOKEN_KEYS,
} from './token-state-test-setup';
import { savedTokenOf, savedTokenSchema } from './token-state';

vi.mock('../content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithEgg } = await import('./two-sided-test-setup');
  return { ...original, CONTENT: contentWithEgg(original.CONTENT) };
});

const AT = { columnIndex: 1, rowIndex: 1 };
const BESIDE = { columnIndex: 2, rowIndex: 1 };
const HELD = 'play:t900';
const PORTAL = HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT;

type Fields = Record<string, unknown>;

const boulderWith = (fields: Fields) => (id: string) =>
  ({ ...plain(HexObjectFactory.create(id, 'boulder')), ...fields }) as unknown as THexobject;
const caveWith = (fields: Fields) => (id: string) => {
  const cave = plain(HexObjectFactory.create(id, 'cave-exit'));
  return { ...cave, construction: { ...(cave.construction as object), ...fields } } as never;
};

const INVALID = [
  { what: 'a wrong type', create: boulderWith({ quantity: 'secret-2' }), reason: 'quantity' },
  {
    what: 'a wrong type in the group',
    create: caveWith({ integrity: 'secret-3' }),
    reason: 'construction.integrity',
  },
  { what: 'an unknown field', create: boulderWith({ reverse: 'secret-cave' }), reason: 'reverse' },
  {
    what: 'an invalid nested state',
    create: boulderWith({ container: { ...chest, status: 'secret-open' } }),
    reason: 'container.status',
  },
  {
    what: 'the state of another group',
    create: boulderWith({ creature: { hp: 3 } }),
    reason: 'creature',
  },
  {
    what: 'the item token of another kind',
    create: boulderWith({ token: testItemToken('hero-1', 'item-1', 'axe') }),
    reason: 'the item token differs from the token kind',
  },
  {
    what: 'a changed content property',
    create: boulderWith({ collision: 'none' }),
    reason: 'collision',
  },
  {
    what: 'no group state',
    create: (id: string) =>
      ({
        ...plain(HexObjectFactory.create(id, 'cave-exit')),
        construction: undefined,
      }) as unknown as THexobject,
    reason: 'construction',
  },
  {
    what: 'the removed resource state',
    create: boulderWith({ resource: { amount: 1 } }),
    reason: 'resource',
  },
] as const;

function heldBoard(game: GameBoards = testGame()) {
  const map = testBoard({ width: 3, height: 3 }, game);
  const held = { ...HexObjectFactory.create(HELD, 'boulder'), concealed: true as const };
  expect(game.croupier.placeToken(map, AT, held)).toEqual({ kind: 'PLACED' });
  return { game, map };
}

function stateOf(game: GameBoards, maps: readonly HexMapModel[]) {
  return structuredClone({
    ids: game.tokens.ids(),
    stacks: maps.map((map) => [...game.tokens.stacksOn(map)]),
    events: game.tokenEvents.peek(),
    serial: game.croupier.nextTokenSerial,
  });
}

function reopened(game: GameBoards, map: HexMapModel): readonly THexobject[] {
  const target = testGame();
  const opened = testBoard({ width: 3, height: 3 }, target);
  const tokens = game.tokens
    .stackAt(map, AT)
    .map((token) => hydrateToken(savedTokenSchema.parse(stored(savedTokenOf(token)))));
  restoreStacks(opened, [{ at: AT, tokens }], refuseMissingCell);
  return target.tokens.stackAt(opened, AT);
}

afterEach(() => vi.restoreAllMocks());

describe('REQ-TF-033 REQ-TF-035 the croupier refuses a new token with an invalid state', () => {
  it.each(INVALID)('REQ-TF-033 REQ-TF-035 TF-F20 $what enters no board', ({ create, reason }) => {
    const { game, map } = heldBoard();
    const held = game.tokens.get(HELD);
    const before = stateOf(game, [map]);

    const refusals = [
      game.croupier.placeNewToken(map, AT, create),
      game.croupier.placeToken(map, AT, create('play:t901')),
      game.croupier.restoreToken(map, AT, create('play:t901')),
    ];

    for (const refusal of refusals) {
      expect(refusal).toMatchObject({ kind: 'REFUSED', code: 'TOKEN_STATE_REFUSED' });
      expect((refusal as Extract<TokenRefusal, { reasons: unknown }>).reasons).toContain(reason);
      expect(JSON.stringify(refusal)).not.toContain('secret-');
    }
    expect(stateOf(game, [map])).toEqual(before);
    expect(game.tokens.get(HELD)).toBe(held);
  });

  it('REQ-TF-035 a refused token spends no id and the next one takes it', () => {
    const { game, map } = heldBoard();
    const refused = game.croupier.placeNewToken(map, AT, boulderWith({ quantity: 0 }));

    const placed = game.croupier.placeNewToken(map, AT, boulderWith({ quantity: 2 }));

    expect(refused.kind).toBe('REFUSED');
    expect(placed).toMatchObject({ kind: 'PLACED', token: { id: 'play:t1', quantity: 2 } });
    expect(game.croupier.nextTokenSerial).toBe(2);
  });

  it('REQ-TF-037 a taken id and a disabled kind keep their own refusal', () => {
    const { game, map } = heldBoard(productionGame());

    expect(game.croupier.placeToken(map, AT, boulderWith({ quantity: 'x' })(HELD))).toEqual({
      kind: 'REFUSED',
      code: 'TOKEN_ID_TAKEN',
    });
    expect(
      game.croupier.placeToken(map, AT, HexObjectFactory.create('play:t901', 'coins')),
    ).toEqual({ kind: 'REFUSED', tokenKind: 'coins' });
  });

  it('REQ-TF-033 a hero with an invalid state enters no board', () => {
    const { game, map } = heldBoard();
    const create = HexObjectFactory.create.bind(HexObjectFactory);
    vi.spyOn(HexObjectFactory, 'create').mockImplementation((id, key) => ({
      ...create(id, key),
      quantity: 0,
    }));
    const before = stateOf(game, [map]);

    expect(() => moveHero({ map }, { id: 'hero-1', sight: NO_GEAR }, BESIDE)).toThrow(
      HeroPlacementRefusedError,
    );
    expect(stateOf(game, [map])).toEqual(before);
  });
});

describe('REQ-TF-036 a pair enters whole or not at all', () => {
  it.each([1, 2])('REQ-TF-036 an invalid token %i refuses both', (bad) => {
    const game = productionGame();
    const maps = ['field', 'camp'].map((id) => testBoard({ id, width: 3, height: 3 }, game));
    const create = HexObjectFactory.create.bind(HexObjectFactory);
    vi.spyOn(HexObjectFactory, 'create').mockImplementation((id, key, overrides) => {
      const token = create(id, key, overrides);
      return id === `play:t${bad}` ? { ...token, quantity: 0 } : token;
    });
    const before = stateOf(game, maps);

    const pair = game.croupier.placeNewPair(
      { board: maps[0], at: AT },
      { board: maps[1], at: AT },
      PORTAL,
    );

    expect(pair).toMatchObject({ kind: 'REFUSED', code: 'TOKEN_STATE_REFUSED' });
    expect(stateOf(game, maps)).toEqual(before);
  });
});

describe('REQ-TF-037 REQ-TF-039 a valid token enters and survives a save and a load', () => {
  it.each(TOKEN_KEYS.filter((kind) => kind !== HEXOBJECT_KEYS.HERO))(
    'REQ-TF-037 %s enters with the defaults of the factory',
    (kind) => {
      const game = testGame();
      const map = testBoard({ width: 3, height: 3 }, game);
      const token = HexObjectFactory.create('play:t1', kind);
      const built = plain(token);

      expect(game.croupier.placeToken(map, AT, token)).toEqual({ kind: 'PLACED' });

      expect(game.tokens.get('play:t1')).toBe(token);
      expect(plain(token)).toEqual(built);
      expect(reopened(game, map).map(plain)).toEqual([built]);
    },
  );

  it.each(STATE_CASES)('REQ-TF-039 $kind enters with $group $field and keeps it', (row) => {
    const game = testGame();
    const map = testBoard({ width: 3, height: 3 }, game);
    const token = edited(row, row.value) as unknown as THexobject;

    expect(game.croupier.placeToken(map, AT, token)).toEqual({ kind: 'PLACED' });

    expect(plain(token)).toEqual(edited(row, row.value));
    expect(reopened(game, map).map(plain)).toEqual([plain(token)]);
  });

  it('REQ-TF-039 health enters as a load gives it back', () => {
    const game = testGame();
    const map = testBoard({ width: 3, height: 3 }, game);
    const row = { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'hp' } as const;
    const token = edited(row, 2.449) as unknown as THexobject;

    game.croupier.placeToken(map, AT, token);

    expect(token).toMatchObject({ creature: { hp: 2.4 } });
    expect(reopened(game, map).map(plain)).toEqual([plain(token)]);
  });

  it('REQ-TF-037 a placed token shares nothing with the content', () => {
    const { map } = heldBoard();
    const content = structuredClone(CONTENT['cave-exit']);
    const placed = croupierOf(map).placeNewToken(map, BESIDE, caveWith({ integrity: 5 }));
    if (placed.kind === 'REFUSED') throw new Error('REFUSED');

    expect(CONTENT['cave-exit']).toEqual(content);
    expect((placed.token as unknown as Record<string, unknown>).construction).not.toBe(
      (CONTENT['cave-exit'] as unknown as Record<string, unknown>).construction,
    );
  });
});

describe('REQ-TF-037 REQ-TF-038 authored and saved tokens', () => {
  const silesia = () => {
    const game = productionGame();
    return createServerWorldWithoutHero('silesia', 'origin', 'seed', 'hero-1', NO_GEAR, game);
  };

  it('REQ-TF-037 the trees, boulders and caves of a drawing lie with the overrides of the legend', () => {
    const { map } = withTokensLaidOut(silesia(), 'DRAWN');
    const { drawing } = locationRow('silesia');
    const authored = layoutOfDrawing(drawing!, map.id, 'DRAWN').map(({ token }) => token);

    for (const kind of ['tree', 'boulder', 'cave-entrance'] as const) {
      const ofKind = ({ hexobjectKey }: THexobject) => hexobjectKey === kind;
      expect(authored.some(ofKind)).toBe(true);
      expect(tokensOf(map).filter(ofKind)).toEqual(authored.filter(ofKind));
    }
    expect(tokensOf(map)).toContainEqual(
      expect.objectContaining({
        hexobjectKey: 'cave-entrance',
        construction: expect.objectContaining({ delveProfileId: 'silesia-cave-north' }) as unknown,
      }),
    );
  });

  it('REQ-TF-038 an invalid drawn token is a content defect, not a damaged save', () => {
    const world = silesia();
    const create = HexObjectFactory.create.bind(HexObjectFactory);
    vi.spyOn(HexObjectFactory, 'create').mockImplementation(
      (id, key: THexobjectKey, overrides) => ({
        ...create(id, key, overrides),
        quantity: 0,
      }),
    );

    expect(() => withTokensLaidOut(world, 'DRAWN')).toThrow(TokenStateRefusedError);
    expect(tokensOf(world.map)).toEqual([]);
  });

  it('REQ-TF-038 an invalid saved token is a damaged save', () => {
    const { game, map } = heldBoard();
    const before = stateOf(game, [map]);
    const stacks = [{ at: AT, tokens: [boulderWith({ quantity: 'secret-2' })('play:t901')] }];

    const load = () =>
      readSaveDocument('srv-placement', () => restoreStacks(map, stacks, refuseMissingCell));

    expect(load).toThrow(SaveDocumentInvalidError);
    expect(stateOf(game, [map])).toEqual(before);
  });
});

function tokensOf(map: HexMapModel): THexobject[] {
  return [...TokenRegistry.required(map).stacksOn(map).values()].flat();
}
