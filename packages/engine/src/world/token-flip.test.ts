import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { CONTENT } from '../content/content-map';
import type * as ContentMap from '../content/content-map';
import { contentKey } from '../content/content-keys';
import { ContentDefinitionSchema } from '../content/content-schema';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { interact } from '../token-interaction/interact';
import { parseCoordinateKey } from '../utils/hex-utils';
import { projectWorldForClient, projectWorldSnapshot, visibleTokensOf } from './client-projection';
import {
  FREE,
  HERO,
  idAt,
  opened,
  put,
  reload,
  BOULDER,
  savedWith,
  silesia,
  tokenAt,
  TREE,
} from './drawn-token-test-setup';
import type * as EnabledTokenKinds from './enabled-token-kinds';
import { exploreCells, hideCells } from './exploration-test-setup';
import { croupierOf, GameBoards } from './game-boards';
import { testBoard, testGame } from './game-boards-test-setup';
import { SaveDocumentInvalidError } from './save-document-error';
import { storedBoardOf } from './saved-board-test-setup';
import { clientWorldSnapshotSchema } from './server-world';
import type { TravelRun } from './travel-types';
import { accessibleTokenOf, tokenOnBoard } from './token-commands';
import { flipToken } from './token-flip';
import { TokenStateRefusedError } from './token-mutation';
import { savedTokenOf, savedTokenSchema } from './token-state';
import { hydrateToken } from './hydrate-token';
import { EGG, PILE } from './two-sided-test-setup';

vi.mock('../content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithTwoSides } = await import('./two-sided-test-setup');
  return { ...original, CONTENT: contentWithTwoSides(original.CONTENT) };
});
vi.mock('./enabled-token-kinds', async (importOriginal) => {
  const { kindsWithItems } = await import('./two-sided-test-setup');
  return kindsWithItems(await importOriginal<typeof EnabledTokenKinds>());
});

const AT = parseCoordinateKey('1:1');
const ONE_SIDED = 'chest';
const [FLIPPED_BACK, FLIPPED_FRONT] = ['BACK', 'FRONT'].map((face) => ({ kind: 'FLIPPED', face }));
const refused = (code: string) => ({ kind: 'REFUSED', code });

const token = (id: string, kind: string): THexobject =>
  HexObjectFactory.create(id, contentKey(kind));
const withFace = (held: THexobject, activeFace: unknown) =>
  ({ ...held, twoSided: { activeFace } }) as THexobject;
const stored = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

function board() {
  const game = testGame();
  const map = testBoard({ width: 4, height: 4 }, game);
  const croupier = croupierOf(map);
  const lay = (id: string, kind: string) => croupier.placeToken(map, AT, token(id, kind));
  const fill = (kind: string, count: number) =>
    Array.from({ length: count }, (_, index) => {
      expect(lay(`${kind}-${index}`, kind)).toEqual({ kind: 'PLACED' });
      return `${kind}-${index}`;
    });
  const stack = () => game.tokens.stackAt(map, AT);
  const faces = () => stack().map(({ twoSided }) => twoSided?.activeFace);
  const state = () =>
    structuredClone({
      stacks: [...game.tokens.stacksOn(map)],
      events: game.tokenEvents.peek(),
      serial: game.croupier.nextTokenSerial,
    });
  return { game, map, croupier, lay, fill, stack, faces, state };
}

describe('REQ-TS-001 REQ-TS-002 a kind declares its second side', () => {
  const declares = (kind: string, twoSided: unknown) =>
    ContentDefinitionSchema.safeParse({ ...CONTENT[contentKey(kind)], twoSided }).success;

  it('REQ-TS-001 REQ-RT-027 REQ-RT-028 only the tree and the boulder have a second side', async () => {
    const shipped = await vi.importActual<typeof ContentMap>('../content/content-map');
    const declared = Object.values(shipped.CONTENT).filter(({ twoSided }) => twoSided);

    expect(declared.map(({ hexobjectKey }) => hexobjectKey).sort()).toEqual(['boulder', 'tree']);
  });

  it('REQ-TS-001 a one-sided token has no face', () => {
    expect(token('chest', ONE_SIDED)).not.toHaveProperty('twoSided');
  });

  it('REQ-TS-002 REQ-TS-017 the declaration names the back or is absent, and a hero has none', () => {
    const back = { type: 'TOKEN', hexobjectKey: 'coins' };
    expect([{ back }, undefined].map((value) => declares('tree', value))).toEqual([true, true]);
    const wrong = [true, false, {}, 'coins', { back: 'coins' }, { back, front: back }];
    expect(wrong.map((value) => declares('tree', value))).toEqual(wrong.map(() => false));
    expect(declares('hero', { back })).toBe(false);
  });

  it.each(['tree', 'boulder', EGG])('REQ-TS-003 REQ-TS-015 a new %s shows its front', (kind) => {
    expect(token('new', kind)).toMatchObject({ twoSided: { activeFace: 'FRONT' } });
  });
});

describe('REQ-TS-001 a one-sided kind stays as it was', () => {
  const ONE_SIDED_KINDS = Object.values(CONTENT)
    .filter(({ twoSided, groupType }) => !twoSided && groupType !== EHexobjectGroup.HERO)
    .map(({ hexobjectKey }) => hexobjectKey);

  it.each(ONE_SIDED_KINDS)('REQ-TS-001 %s has no face in the game, save or client', (kind) => {
    const { map, lay, stack, state } = board();
    lay('one', kind);
    const saved = savedTokenOf(stack()[0]);
    const before = state();

    expect(stack()[0]).not.toHaveProperty('twoSided');
    expect(saved).not.toHaveProperty('twoSided');
    expect(hydrateToken(savedTokenSchema.parse(stored(saved)))).toEqual(token('one', kind));
    expect(visibleTokensOf(map, 'UNFOGGED')).toEqual([{ id: 'one', kind, coordinates: AT }]);
    expect(flipToken(map, 'one')).toEqual(refused('TOKEN_SINGLE_SIDED'));
    expect(state()).toEqual(before);
  });
});

describe('REQ-TS-004 REQ-TS-010 a flip turns the same physical token', () => {
  it.each(['tree', 'boulder', EGG])('REQ-TS-010 REQ-TS-015 a %s turns over and back', (kind) => {
    const { map, croupier, lay, stack, state } = board();
    lay('one', kind);
    croupier.changeTokenState(map, 'one', { ...stack()[0], quantity: 2 });
    const live = stack()[0];
    const before = state();

    expect(flipToken(map, 'one')).toEqual(FLIPPED_BACK);

    expect(stack()).toHaveLength(1);
    expect(stack()[0]).toBe(live);
    const [[, [held]]] = before.stacks;
    expect(live).toEqual({ ...held, twoSided: { activeFace: 'BACK' } });
    expect(state().serial).toBe(before.serial);
    expect(state().events.slice(before.events.length)).toEqual([
      {
        type: 'TOKEN_STATE_CHANGED',
        payload: { tokenId: 'one', boardId: map.id, at: AT, changed: ['twoSided'] },
      },
    ]);

    expect(flipToken(map, 'one')).toEqual(FLIPPED_FRONT);
    expect(state().stacks).toEqual(before.stacks);
  });

  it('REQ-TS-004 two trees keep their own faces', () => {
    const { map, croupier, lay } = board();
    lay('one', 'tree');
    croupier.placeToken(map, parseCoordinateKey('2:2'), token('two', 'tree'));

    flipToken(map, 'one');

    const faces = ['one', 'two'].map((id) => tokenOnBoard(map, id)?.twoSided?.activeFace);
    expect(faces).toEqual(['BACK', 'FRONT']);
    expect(token('three', 'tree').twoSided?.activeFace).toBe('FRONT');
  });
});

describe('REQ-TS-005 REQ-TS-006 a refused flip changes nothing', () => {
  it('REQ-TS-006 a one-sided, a covered, a hidden and a missing token do not turn', () => {
    const cases = [
      { kind: ONE_SIDED, target: 'top', code: 'TOKEN_SINGLE_SIDED' },
      { kind: PILE, target: 'top', code: 'TOKEN_SINGLE_SIDED' },
      { kind: 'boulder', target: 'secret', code: 'HIDDEN' },
      { kind: 'boulder', target: 'nobody', code: 'HIDDEN' },
    ];
    for (const { kind, target, code } of cases) {
      const { map, croupier, lay, state } = board();
      croupier.placeToken(map, AT, { ...token('secret', 'tree'), concealed: true });
      lay('top', kind);
      const before = state();

      expect(flipToken(map, target)).toEqual(refused(code));
      expect(state()).toEqual(before);
    }
  });

  it('REQ-TS-006 REQ-TS-009 a covered boulder does not turn, also under a turned one', () => {
    const { map, fill, state } = board();
    const boulders = fill('boulder', 3);
    flipToken(map, boulders[2]);
    const before = state();

    expect(flipToken(map, boulders[0])).toEqual(refused('TOKEN_COVERED'));
    expect(flipToken(map, boulders[1])).toEqual(refused('TOKEN_COVERED'));
    expect(state()).toEqual(before);
  });

  it('REQ-TS-006 a removed token does not turn', () => {
    const { map, croupier, lay, state } = board();
    lay('one', 'tree');
    croupier.removeToken(map, 'one');
    const before = state();

    expect(flipToken(map, 'one')).toEqual(refused('HIDDEN'));
    expect(state()).toEqual(before);
  });

  it.each([
    { what: 'an unknown face', kind: 'tree', twoSided: { activeFace: 'SIDE' } },
    { what: 'no face value', kind: 'tree', twoSided: {} },
    { what: 'an extra field', kind: 'tree', twoSided: { activeFace: 'BACK', outcome: 'cave' } },
    { what: 'a missing state', kind: 'tree', twoSided: undefined },
    { what: 'a face of a one-sided kind', kind: ONE_SIDED, twoSided: { activeFace: 'FRONT' } },
  ])('REQ-TS-006 REQ-TS-011 $what is refused at the change and at the entry', (row) => {
    const { map, croupier, lay, stack, state } = board();
    lay('one', row.kind);
    const next = { ...stack()[0], twoSided: row.twoSided } as THexobject;
    const newcomer = { ...next, id: 'two' };
    const before = state();

    expect(() => croupier.changeTokenState(map, 'one', next)).toThrow(TokenStateRefusedError);
    expect(croupier.placeToken(map, parseCoordinateKey('2:2'), newcomer)).toMatchObject(
      refused('TOKEN_STATE_REFUSED'),
    );
    expect(state()).toEqual(before);
  });

  it('REQ-TS-005 nobody turns a placed token past the croupier', () => {
    const { lay, stack } = board();
    lay('one', 'tree');

    expect(() => (stack()[0].twoSided!.activeFace = 'BACK')).toThrow(TypeError);
  });
});

describe('REQ-TS-007 REQ-TS-008 REQ-TS-009 sides and stacks are independent', () => {
  it.each([
    { kind: ONE_SIDED, max: 1, face: undefined },
    { kind: PILE, max: 3, face: undefined },
    { kind: 'tree', max: 1, face: 'FRONT' },
    { kind: 'boulder', max: 5, face: 'FRONT' },
  ])('REQ-TS-007 $kind stacks to $max and starts with the face $face', ({ kind, max, face }) => {
    const { fill, lay, faces } = board();
    fill(kind, max);

    expect(lay('one-more', kind)).toEqual(refused('TOKEN_CELL_TAKEN'));
    expect(faces()).toEqual(Array(max).fill(face));
  });

  it('REQ-TS-008 the turned top of five boulders stays the fifth token of the stack', () => {
    const { map, fill, lay, stack, faces } = board();
    const boulders = fill('boulder', 5);

    expect(flipToken(map, boulders[4])).toEqual(FLIPPED_BACK);

    expect(stack().map(({ id }) => id)).toEqual(boulders);
    expect(faces()).toEqual(['FRONT', 'FRONT', 'FRONT', 'FRONT', 'BACK']);
    expect(lay('sixth', 'boulder')).toEqual(refused('TOKEN_CELL_TAKEN'));
    expect(accessibleTokenOf(map, boulders[0])?.id).toBe(boulders[4]);
  });

  it('REQ-TS-009 a removal of the turned top opens the next front', () => {
    const { map, croupier, fill, faces } = board();
    const boulders = fill('boulder', 5);
    flipToken(map, boulders[4]);

    croupier.removeToken(map, boulders[4]);

    expect(faces()).toEqual(['FRONT', 'FRONT', 'FRONT', 'FRONT']);
    expect(accessibleTokenOf(map, boulders[0])?.id).toBe(boulders[3]);
    expect(flipToken(map, boulders[3])).toEqual(FLIPPED_BACK);
  });

  it('REQ-TS-008 a front boulder lies on a turned one', () => {
    const { map, lay, faces } = board();
    lay('lower', 'boulder');
    flipToken(map, 'lower');

    expect(lay('upper', 'boulder')).toEqual({ kind: 'PLACED' });
    expect(faces()).toEqual(['BACK', 'FRONT']);
  });

  it('REQ-TS-009 an action on a boulder under a turned one is refused', () => {
    const world = silesia();
    put(world, '5:8', 'boulder', 2);
    exploreCells(world.map, parseCoordinateKey('5:8'));
    flipToken(world.map, 'play:t2');
    const run = {
      world,
      heroId: HERO,
      inventory: { equip: { weapon: null, shield: null } },
    } as unknown as TravelRun;

    const outcome = interact(run, {
      toolId: `${HERO}:hand:weapon`,
      targetId: 'play:t1',
      action: EHexActionType.ENTER,
    });

    expect(outcome).toMatchObject({ code: 'TOKEN_COVERED' });
  });
});

describe('REQ-TS-012 the face survives a save and a load', () => {
  const faceAt = (world: ReturnType<typeof silesia>, cell: string) =>
    tokenAt(world, cell)?.twoSided?.activeFace;

  it.each([
    { kind: 'tree', cell: TREE },
    { kind: 'boulder', cell: BOULDER },
  ])('REQ-TS-012 a drawn $kind keeps its back over two loads', ({ kind, cell }) => {
    const world = silesia();
    flipToken(world.map, idAt(cell));

    const twice = reload(reload(world));

    expect(faceAt(twice, cell)).toBe('BACK');
    expect(storedBoardOf(twice).drawnChanges).toEqual([
      {
        change: 'CHANGED',
        id: idAt(cell),
        hexobjectKey: kind,
        state: { twoSided: { activeFace: 'BACK' } },
      },
    ]);
  });

  it('REQ-TS-012 a drawn token that turns back leaves no record', () => {
    const world = silesia();
    flipToken(world.map, idAt(TREE));
    const turned = reload(world);

    expect(flipToken(turned.map, idAt(TREE))).toEqual(FLIPPED_FRONT);

    expect(storedBoardOf(turned).drawnChanges).toEqual([]);
    expect(faceAt(reload(turned), TREE)).toBe('FRONT');
  });

  it('REQ-TS-012 a drawn token that turns back keeps its other change', () => {
    const world = silesia();
    const { map } = world;
    croupierOf(map).changeTokenState(map, idAt(TREE), { ...tokenAt(world, TREE)!, quantity: 2 });
    flipToken(map, idAt(TREE));
    const turned = reload(world);
    flipToken(turned.map, idAt(TREE));

    expect(storedBoardOf(turned).drawnChanges).toMatchObject([{ state: { quantity: 2 } }]);
    expect(tokenAt(reload(turned), TREE)).toEqual(tokenAt(turned, TREE));
  });

  it('REQ-TS-012 played boulders keep mixed faces, ids and order', () => {
    const world = silesia();
    put(world, FREE, 'boulder', 3);
    flipToken(world.map, 'play:t3');

    const back = reload(reload(world));
    const stackOf = ({ map }: typeof world) =>
      GameBoards.ofBoard(map).tokens.stackAt(map, parseCoordinateKey(FREE));

    expect(stackOf(back)).toEqual(stackOf(world));
    expect(stackOf(back).map(({ twoSided }) => twoSided?.activeFace)).toEqual([
      'FRONT',
      'FRONT',
      'BACK',
    ]);
    flipToken(back.map, 'play:t3');
    expect(savedTokenOf(tokenOnBoard(back.map, 'play:t3')!)).toMatchObject({
      twoSided: { activeFace: 'FRONT' },
    });
  });

  it.each(['tree', 'boulder', EGG])('REQ-TS-012 an old save of a %s opens on its front', (kind) => {
    const old = stored(savedTokenOf(token('play:t1', kind))) as Record<string, unknown>;
    delete old.twoSided;

    expect(hydrateToken(savedTokenSchema.parse(old))).toEqual(token('play:t1', kind));
  });

  it('REQ-TS-011 a saved face without the declaration is refused', () => {
    const chest = stored(savedTokenOf(token('play:t1', ONE_SIDED))) as THexobject;
    expect(savedTokenSchema.safeParse(withFace(chest, 'BACK')).success).toBe(false);

    const gate = { change: 'CHANGED', id: idAt('9:5'), hexobjectKey: 'camping-entrance' };
    const saved = savedWith({ ...gate, state: { twoSided: { activeFace: 'BACK' } } });
    expect(() => opened(saved)).toThrow(SaveDocumentInvalidError);
  });

  it.each(['SIDE', null])('REQ-TS-011 a saved face %s of a drawn tree is refused', (face) => {
    const tree = { change: 'CHANGED', id: idAt(TREE), hexobjectKey: 'tree' };
    const saved = savedWith({ ...tree, state: { twoSided: { activeFace: face } } });

    expect(() => opened(saved)).toThrow(SaveDocumentInvalidError);
  });
});

describe('REQ-TS-014 the client sees only the active face', () => {
  const sent = (world: ReturnType<typeof silesia>, id: string) =>
    projectWorldForClient(world, 'PLAYER').tokens.find((held) => held.id === id);

  it('REQ-TS-014 REQ-TS-029 a turned token sends its face and what it shows', () => {
    const world = silesia();
    exploreCells(world.map, parseCoordinateKey(TREE));
    const id = idAt(TREE);
    const tree = { id, kind: 'tree', coordinates: parseCoordinateKey(TREE) };
    expect(sent(world, id)).toEqual({ ...tree, face: 'FRONT' });

    flipToken(world.map, idAt(TREE));

    expect(sent(world, id)).toEqual({ ...tree, face: 'BACK', activeKind: 'cave-entrance' });
    expect(sent(world, HERO)).not.toHaveProperty('face');
    const snapshot = projectWorldSnapshot(world, 'PLAYER', []);
    expect(clientWorldSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    expect(JSON.stringify(snapshot)).not.toMatch(/twoSided|activeFace/);
  });

  it('REQ-TS-014 a token under fog sends nothing', () => {
    const world = silesia();
    flipToken(world.map, idAt(TREE));
    hideCells(world.map, parseCoordinateKey(TREE));

    expect(sent(world, idAt(TREE))).toBeUndefined();
  });
});

it('REQ-TS-016 the flip knows no token kind, resource, tool or reward', () => {
  const source = readFileSync(new URL('./token-flip.ts', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/from '([^']+)'/g)].map(([, path]) => path);

  expect(imports).toEqual([
    '../abstraction/hexobject-abstraction',
    '../map/models/hex-map-model',
    './back-outcome',
    './game-boards',
    './token-commands',
  ]);
  expect(source).not.toMatch(/resource|boulder|tree|HEXOBJECT_KEYS|groupType/i);
});
