import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import { CONTENT, type TContentCatalogue } from '../content/content-map';
import type * as ContentMap from '../content/content-map';
import { contentKey } from '../content/content-keys';
import { backFaceFailures } from '../content/validate-two-sided';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { isEnterableTile } from '../hero-movement/move-planner';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { parseCoordinateKey } from '../utils/hex-utils';
import { activeBehaviorOf } from './active-behavior';
import { revealedTokensOf } from './client-projection';
import { projectTokenEvents, visibleTokenSpots } from './client-token-events';
import {
  FREE,
  idAt,
  idsAt,
  opened,
  played,
  put,
  savedWith,
  silesia,
  tokenAt,
  TREE,
} from './drawn-token-test-setup';
import type * as EnabledTokenKinds from './enabled-token-kinds';
import { exploreCells, hideCells } from './exploration-test-setup';
import { croupierOf, GameBoards } from './game-boards';
import { testBoard, testGame, testGameOfKinds } from './game-boards-test-setup';
import { SaveDocumentInvalidError } from './save-document-error';
import { behaviorOn, boardCellsWithTokens, tokenOnBoard } from './token-commands';
import { flipToken } from './token-flip';
import { TokenStateRefusedError } from './token-mutation';
import { savedTokenOf, savedTokenSchema } from './token-state';
import { CAIRN, EGG, FEATHER, MOSS, MOSSY_ROCK, TWO_WAY_GATE } from './two-sided-test-setup';
import { hydrateToken } from './hydrate-token';

vi.mock('../content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithNonItemBack } = await import('./two-sided-test-setup');
  return { ...original, CONTENT: contentWithNonItemBack(original.CONTENT) };
});
vi.mock('./enabled-token-kinds', async (importOriginal) => {
  const { kindsWithItems } = await import('./two-sided-test-setup');
  return kindsWithItems(await importOriginal<typeof EnabledTokenKinds>());
});

const AT = parseCoordinateKey('1:1');
const SCHEME = { construction: { delveProfileId: 'silesia-cave-north' } };
const token = (kind: string, id = 'one') => HexObjectFactory.create(id, contentKey(kind));
const withSides = (kind: string, twoSided: object, id = 'one') =>
  ({ ...token(kind, id), twoSided }) as THexobject;
const stored = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

function board(...kinds: string[]) {
  const map = testBoard({ width: 4, height: 4 }, testGame());
  kinds.forEach((kind, index) =>
    expect(croupierOf(map).placeToken(map, AT, token(kind, `t${index}`))).toEqual({
      kind: 'PLACED',
    }),
  );
  exploreCells(map, AT);
  return map;
}

describe('REQ-TS-018 one place names the active behavior', () => {
  it.each(Object.keys(CONTENT))('REQ-TS-018 REQ-TS-032 %s acts as itself on its front', (kind) => {
    const held = token(kind);
    expect(activeBehaviorOf(held)).toBe(held);
  });

  it.each([
    ['tree', 'cave-entrance'],
    ['boulder', 'coins'],
    [EGG, 'coins'],
    [TWO_WAY_GATE, 'cave-entrance'],
  ])('REQ-TS-018 REQ-TS-033 a turned %s acts as a new %s', (front, back) => {
    expect(activeBehaviorOf(withSides(front, { activeFace: 'BACK' }))).toEqual(token(back));
  });

  it('REQ-TS-025 only the state of the back reaches the behavior', () => {
    const held = { ...withSides('tree', { activeFace: 'BACK', back: SCHEME }), quantity: 4 };
    const cave = token('cave-entrance') as THexobject & { construction: object };

    expect(activeBehaviorOf(held)).toEqual({
      ...cave,
      construction: { ...cave.construction, ...SCHEME.construction },
    });
  });

  it('REQ-TS-018 REQ-TS-033 the resolver and the discovery name no token kind', () => {
    const sources = ['./active-behavior.ts', '../token-interaction/interact.ts'].map((path) =>
      readFileSync(new URL(path, import.meta.url), 'utf8'),
    );
    for (const source of sources)
      expect(source).not.toMatch(/HEXOBJECT_KEYS|boulder|tree|coins|cave/);
  });
});

describe('REQ-TS-019 a turned token stays the same physical token', () => {
  it('REQ-TS-019 the identity, the place, the order and the registry stay', () => {
    const map = board('boulder', 'boulder', 'boulder');
    const { tokens } = GameBoards.ofBoard(map);
    const identity = () =>
      tokens
        .stackAt(map, AT)
        .map(({ id, hexobjectKey, groupType }) => [id, hexobjectKey, groupType]);
    const before = { identity: identity(), size: tokens.size, ids: tokens.ids() };

    flipToken(map, 't2');

    expect({ identity: identity(), size: tokens.size, ids: tokens.ids() }).toEqual(before);
    expect(behaviorOn(map, { coordinates: AT })).toMatchObject({ id: 't2', hexobjectKey: 'coins' });
    expect(tokens.get('t2')).toMatchObject({ hexobjectKey: 'boulder', groupType: 'resource' });
  });
});

describe('REQ-TS-025 the state of the back', () => {
  it('REQ-TS-025 it survives flips, a save and a change of the physical state', () => {
    const map = board('tree');
    const croupier = croupierOf(map);
    const held = () => tokenOnBoard(map, 't0')!;
    croupier.changeTokenState(map, 't0', {
      ...held(),
      twoSided: { activeFace: 'FRONT', back: SCHEME },
    });
    flipToken(map, 't0');
    croupier.changeTokenState(map, 't0', { ...held(), quantity: 2 });
    flipToken(map, 't0');

    expect(held()).toMatchObject({
      twoSided: { activeFace: 'FRONT', back: SCHEME },
      quantity: 2,
    });
    const saved = stored(savedTokenOf(held()));
    expect(hydrateToken(savedTokenSchema.parse(saved))).toEqual(held());
    expect(JSON.stringify(saved)).not.toMatch(/cave-entrance|hexobjectKey":"coins|Forgotten/);
  });

  it.each([
    ['an unknown field', 'tree', { construction: { outcome: 'cave' } }],
    ['a wrong type', 'tree', { construction: { integrity: 'high' } }],
    ['a content lock', 'tree', { construction: { isLocked: true } }],
    ['another group', 'tree', { loot: { amount: 9 } }],
    ['no group', 'tree', {}],
    ['a back without state', 'boulder', SCHEME],
  ])('REQ-TS-025 %s is refused at the change, at the entry and at the load', (_, kind, back) => {
    const map = board(kind);
    const twoSided = { activeFace: 'BACK', back };
    const next = withSides(kind, twoSided, 't0');

    expect(() => croupierOf(map).changeTokenState(map, 't0', next)).toThrow(TokenStateRefusedError);
    const newcomer = withSides(kind, twoSided, 'new');
    expect(croupierOf(map).placeToken(map, parseCoordinateKey('2:2'), newcomer)).toMatchObject({
      code: 'TOKEN_STATE_REFUSED',
    });
    expect(savedTokenSchema.safeParse(stored(next)).success).toBe(false);
    expect(tokenOnBoard(map, 't0')).toEqual(token(kind, 't0'));
  });

  it('REQ-TS-025 a drawn tree with a wrong back state is a damaged save', () => {
    const tree = { change: 'CHANGED', id: idAt(TREE), hexobjectKey: 'tree' };
    const saved = (back: object) =>
      savedWith({ ...tree, state: { twoSided: { activeFace: 'BACK', back } } });

    expect(tokenAt(opened(saved(SCHEME)), TREE)?.twoSided).toEqual({
      activeFace: 'BACK',
      back: SCHEME,
    });
    expect(() => opened(saved({ construction: { outcome: 1 } }))).toThrow(SaveDocumentInvalidError);
  });
});

describe('REQ-TS-028 the physical kind decides who may stand', () => {
  const passable = (map: ReturnType<typeof board>) => isEnterableTile(map, AT);

  it('REQ-TS-028 a light back never opens the cell of a solid token', () => {
    expect(passable(board(FEATHER))).toBe(true);
    for (const kinds of [[CAIRN], [CAIRN, CAIRN, CAIRN]]) {
      const map = board(...kinds);
      expect(passable(map)).toBe(false);

      flipToken(map, `t${kinds.length - 1}`);

      expect(behaviorOn(map, { coordinates: AT })?.hexobjectKey).toBe(FEATHER);
      expect(passable(map)).toBe(false);
    }
  });

  it('REQ-TS-028 the cell opens only after the last solid token leaves', () => {
    const map = board(CAIRN, CAIRN);
    flipToken(map, 't1');

    croupierOf(map).removeToken(map, 't1');
    expect(passable(map)).toBe(false);
    croupierOf(map).removeToken(map, 't0');
    expect(passable(map)).toBe(true);
  });

  it('REQ-TS-027 a turned boulder takes another boulder and refuses a coin and a hero', () => {
    const map = board('boulder');
    flipToken(map, 't0');
    const croupier = croupierOf(map);
    const taken = { kind: 'REFUSED', code: 'TOKEN_CELL_TAKEN' };

    expect(croupier.placeToken(map, AT, token('coins', 'coin'))).toEqual(taken);
    expect(croupier.placeHero(map, AT, 'hero-1')).toEqual(taken);
    expect(croupier.placeToken(map, AT, token('boulder', 'boulder'))).toEqual({ kind: 'PLACED' });
    expect(boardCellsWithTokens(map).stackAt({ coordinates: AT })).toHaveLength(2);
  });
});

describe('REQ-TS-026 a content check of the back', () => {
  const { tree, coins } = CONTENT;
  const boulder = { ...CONTENT.boulder, sharedWith: undefined };
  const cave = CONTENT['cave-entrance'];
  const back = (hexobjectKey: string) => ({
    back: { type: 'TOKEN' as const, hexobjectKey: hexobjectKey as THexobjectKey },
  });
  const kinds = (entries: Record<string, object>) => entries as unknown as TContentCatalogue;
  const codesOf = (entries: Record<string, object>, enabled: string[] = []) =>
    backFaceFailures(kinds(entries), new Set(enabled)).map((failure) => failure.split(':')[0]);
  const front = { ...boulder, twoSided: back('coins') };

  it('REQ-TS-026 shipped content passes', async () => {
    const shipped = await vi.importActual<typeof ContentMap>('../content/content-map');
    expect(backFaceFailures(shipped.CONTENT)).toEqual([]);
  });

  it('REQ-TS-017 REQ-TS-026 an item and a gate are good backs', () => {
    expect(codesOf({ boulder: front, coins }, ['boulder', 'coins'])).toEqual([]);
    expect(
      codesOf({ tree: { ...tree, twoSided: back('cave-entrance') }, 'cave-entrance': cave }),
    ).toEqual([]);
  });

  it('REQ-TS-026 REQ-TM-092 an item that only the content names is a good back', () => {
    const entries = { [CAIRN]: CONTENT[CAIRN], [FEATHER]: CONTENT[FEATHER] };

    expect(codesOf(entries, [CAIRN, FEATHER])).toEqual([]);
  });

  it.each<[string, Record<string, object>, string[]]>([
    ['BACK_UNKNOWN_KIND', { boulder: front }, []],
    ['BACK_IS_ITSELF', { boulder: { ...boulder, twoSided: back('boulder') } }, []],
    ['BACK_HAS_NO_ACTION', { boulder: front, coins: { ...coins, actions: undefined } }, []],
    [
      'BACK_HAS_NO_ACTION',
      { boulder: { ...boulder, twoSided: back('fireplace') }, fireplace: CONTENT.fireplace },
      [],
    ],
    [
      'BACK_ACTION_UNSUPPORTED',
      {
        boulder: { ...boulder, twoSided: back('hero-portal-endpoint') },
        'hero-portal-endpoint': {
          ...CONTENT['hero-portal-endpoint'],
        },
      },
      [],
    ],
    ['BACK_ACTION_UNSUPPORTED', { [MOSSY_ROCK]: CONTENT[MOSSY_ROCK], [MOSS]: CONTENT[MOSS] }, []],
    ['BACK_DISABLED', { boulder: front, coins }, ['boulder']],
    [
      'BACK_FOREIGN_DIMENSION',
      { boulder: front, coins: { ...coins, dimension: 'heaven', sharedWith: undefined } },
      [],
    ],
    ['BACK_BLOCKS_OPEN_FRONT', { boulder: { ...front, collision: 'none' }, coins }, []],
  ])('REQ-TS-026 %s', (code, entries, enabled) => {
    expect(codesOf(entries, enabled)).toEqual([code]);
  });

  it('REQ-TS-026 a cycle and a chain of two-sided kinds are refused', () => {
    const ring = { boulder: front, coins: { ...coins, twoSided: back('boulder') } };
    const chain = {
      boulder: front,
      coins: { ...coins, twoSided: back('cave-entrance') },
      'cave-entrance': cave,
    };

    expect(codesOf(ring)).toEqual(['BACK_IS_TWO_SIDED', 'BACK_IS_TWO_SIDED']);
    expect(codesOf(chain)[0]).toBe('BACK_IS_TWO_SIDED');
  });

  it('REQ-TS-026 a game without the back kind takes no such token', () => {
    const map = testBoard({ width: 4, height: 4 }, testGameOfKinds('boulder'));

    expect(croupierOf(map).placeToken(map, AT, token('boulder'))).toEqual({
      kind: 'REFUSED',
      tokenKind: 'coins',
    });
  });
});

describe('REQ-TS-029 what the client learns about a back', () => {
  const views = (world: ReturnType<typeof silesia>) =>
    revealedTokensOf(world, [parseCoordinateKey(FREE)], 'PLAYER', { weapon: null, shield: null });

  it('REQ-TS-029 a front names no back, a turned token names both kinds', () => {
    const world = silesia();
    put(world, FREE, 'boulder', 2);
    exploreCells(world.map, parseCoordinateKey(FREE));
    expect(JSON.stringify(views(world))).not.toMatch(/coins|activeKind/);

    flipToken(world.map, 'play:t2');

    const [lower, top] = views(world);
    expect(lower).toMatchObject({ kind: 'boulder', face: 'FRONT', options: [] });
    expect(lower).not.toHaveProperty('activeKind');
    expect(top).toMatchObject({ kind: 'boulder', face: 'BACK', activeKind: 'coins' });
    expect(top.options.map(({ action }) => action)).toEqual(['TAKE', 'TAKE']);
  });

  it('REQ-TS-029 fog hides the turned token and its event, and an event names no kind', () => {
    const world = silesia();
    const { map } = world;
    put(world, FREE, 'boulder');
    exploreCells(map, parseCoordinateKey(FREE));
    const { tokenEvents } = GameBoards.ofBoard(map);
    const sentBy = (play: () => void) => {
      tokenEvents.drain();
      const spots = () => new Map([[map.id, visibleTokenSpots(map, 'FOGGED')]]);
      const before = spots();
      play();
      return projectTokenEvents(tokenEvents.drain(), before, spots());
    };
    const [boulder] = played(1);

    expect(sentBy(() => flipToken(map, boulder))).toEqual([
      {
        type: 'TOKEN_STATE_CHANGED',
        payload: { boardId: map.id, tokenId: boulder, at: parseCoordinateKey(FREE) },
      },
    ]);
    hideCells(map, parseCoordinateKey(FREE));
    expect(views(world)).toEqual([]);
    expect(sentBy(() => flipToken(map, boulder))).toEqual([]);
    expect(idsAt(world, FREE)).toEqual([boulder]);
  });
});
