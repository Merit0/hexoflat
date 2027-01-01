import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ContentMap from '../content/content-map';
import { heldAmount } from '../aggregates/execute-player-command';
import { emptyInventoryState, mintItem, type InventoryState } from '../inventory/inventory-state';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { parseCoordinateKey } from '../utils/hex-utils';
import {
  FREE,
  HERO,
  idAt,
  idsAt,
  played,
  put,
  reload,
  BOULDER,
  tokenAt,
} from '../world/drawn-token-test-setup';
import type * as EnabledTokenKinds from '../world/enabled-token-kinds';
import { exploreCells, hideCells } from '../world/exploration-test-setup';
import { croupierOf } from '../world/game-boards';
import { teleportHero } from '../world/hero-presence-test-setup';
import type { ServerWorld } from '../world/server-world';
import { accessibleTokenOf } from '../world/token-commands';
import { flipToken } from '../world/token-flip';
import { CAIRN, EGG, FEATHER, MOSS, MOSSY_ROCK } from '../world/two-sided-test-setup';
import type { WorldOutcome, WorldRun } from '../world/world-commands';
import { runOf } from '../chests/chest-test-setup';
import { actionsOf, besideCell, HAND, stateOf, take, viewOf } from './back-face-test-setup';

vi.mock('../content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithNonItemBack } = await import('../world/two-sided-test-setup');
  return { ...original, CONTENT: contentWithNonItemBack(original.CONTENT) };
});
vi.mock('../world/enabled-token-kinds', async (importOriginal) => {
  const { kindsWithItems } = await import('../world/two-sided-test-setup');
  return kindsWithItems(await importOriginal<typeof EnabledTokenKinds>());
});

const BESIDE = '3:4';
const [FIRST] = played(1);

let world: ServerWorld;

beforeEach(() => {
  world = besideCell(FREE, BESIDE);
});

const codeOf = (outcome: WorldOutcome) => (outcome.ok ? 'OK' : outcome.code);

function taken(outcome: WorldOutcome) {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome;
}

function turned(kind: THexobjectKey, count = 1): string {
  put(world, FREE, kind, count);
  const top = `play:t${count}`;
  expect(flipToken(world.map, top)).toEqual({ kind: 'FLIPPED', face: 'BACK' });
  return top;
}

const fullBag = (): InventoryState => {
  const state = { ...emptyInventoryState(HERO), capacityKg: 10_000 };
  return { ...state, bag: state.bag.map(() => mintItem(state, 'health-bottle', 10)) };
};

describe('REQ-TS-023 a collectible back is taken by the hand', () => {
  it.each(['boulder', EGG])('REQ-TS-023 REQ-TS-033 the whole life of a %s', (kind) => {
    put(world, FREE, kind as THexobjectKey);
    expect(actionsOf(world, FIRST)).toEqual([]);
    expect(codeOf(take(runOf(world), FIRST))).toBe('INVALID_ACTION');

    flipToken(world.map, FIRST);

    expect(idsAt(world, FREE)).toEqual([FIRST]);
    expect(actionsOf(world, FIRST)).toEqual(['TAKE']);
    const run = runOf(world);
    const will = run.progress.knowledge.current;

    const outcome = taken(take(run, FIRST));

    expect(idsAt(world, FREE)).toEqual([]);
    expect(heldAmount(outcome.inventory, 'coins')).toBe(1);
    expect(heldAmount(outcome.inventory, kind)).toBe(0);
    expect(outcome.progress.knowledge.current).toBe(will - 1);
    expect(run.progress.knowledge.current).toBe(will);
    expect(outcome.events.map(({ type }) => type)).toEqual([
      'WILL_SPENT',
      'ITEM_GRANTED',
      'INVENTORY_CHANGED',
    ]);

    const again = take({ ...run, ...outcome }, FIRST);
    expect(again).toEqual({ ok: false, code: 'HIDDEN', events: [], effects: [] });
  });

  it('REQ-TS-022 REQ-TS-033 the same definition acts the same alone and as a back', () => {
    put(world, FREE, 'coins');
    const alone = { actions: actionsOf(world, FIRST), outcome: taken(take(runOf(world), FIRST)) };

    world = besideCell(FREE, BESIDE);
    turned('boulder');
    const back = { actions: actionsOf(world, FIRST), outcome: taken(take(runOf(world), FIRST)) };

    expect(back.actions).toEqual(alone.actions);
    expect(back.outcome.events).toEqual(alone.outcome.events);
    expect(back.outcome.inventory).toEqual(alone.outcome.inventory);
    expect(back.outcome.progress).toEqual(alone.outcome.progress);
  });

  it('REQ-TS-022 a taken sword is one minted token, the same after a replay', () => {
    const takeSword = () => {
      const board = besideCell(FREE, BESIDE);
      put(board, FREE, 'sword');
      return taken(take(runOf(board), FIRST)).inventory.bag.filter(Boolean);
    };

    const [sword, ...rest] = takeSword();

    expect(rest).toEqual([]);
    expect(sword).toMatchObject({ key: 'sword', amount: 1, token: { type: 'sword' } });
    expect(takeSword()).toEqual([sword]);
  });

  it('REQ-TS-022 two swords of one board get two token ids', () => {
    put(world, FREE, 'sword');
    const first = taken(take(runOf(world), FIRST));
    put(world, FREE, 'sword');

    const second = taken(take({ ...runOf(world), inventory: first.inventory }, 'play:t2'));

    const ids = second.inventory.bag.flatMap((item) => item?.token?.id ?? []);
    expect(new Set(ids).size).toBe(2);
  });

  it('REQ-TS-022 the quantity of a standalone token is taken whole', () => {
    put(world, FREE, 'coins');
    const token = accessibleTokenOf(world.map, FIRST)!;
    croupierOf(world.map).changeTokenState(world.map, FIRST, { ...token, quantity: 7 });

    expect(heldAmount(taken(take(runOf(world), FIRST)).inventory, 'coins')).toBe(7);
  });

  it('REQ-TS-025 the quantity of the physical token is no reward of its back', () => {
    const id = turned('boulder');
    const token = accessibleTokenOf(world.map, id)!;
    croupierOf(world.map).changeTokenState(world.map, id, { ...token, quantity: 7 });

    expect(heldAmount(taken(take(runOf(world), id)).inventory, 'coins')).toBe(1);
  });
});

describe('REQ-TS-027 a back in a stack of five', () => {
  it('REQ-TS-027 only the turned top is taken and the next boulder opens on its front', () => {
    const top = turned('boulder', 5);
    const boulders = played(1, 2, 3, 4, 5);
    const lower = () => boulders.slice(0, 4).map((id) => structuredClone(viewOf(world, id)));
    expect(idsAt(world, FREE)).toEqual(boulders);
    const before = stateOf(runOf(world));
    expect(boulders.slice(0, 4).map((id) => codeOf(take(runOf(world), id)))).toEqual(
      Array(4).fill('TOKEN_COVERED'),
    );
    expect(stateOf(runOf(world))).toEqual(before);
    const covered = lower();

    taken(take(runOf(world), top));

    expect(idsAt(world, FREE)).toEqual(boulders.slice(0, 4));
    expect(lower()).toEqual(covered);
    expect(accessibleTokenOf(world.map, boulders[0])?.id).toBe(boulders[3]);
    expect(viewOf(world, boulders[3])).toMatchObject({
      kind: 'boulder',
      face: 'FRONT',
      options: [],
    });
    expect(codeOf(take(runOf(world), boulders[3]))).toBe('INVALID_ACTION');
  });

  it('REQ-TS-021 a covered back is refused too', () => {
    put(world, FREE, 'boulder');
    flipToken(world.map, FIRST);
    put(world, FREE, 'boulder');

    expect(viewOf(world, FIRST)).toMatchObject({ activeKind: 'coins', options: [] });
    expect(codeOf(take(runOf(world), FIRST))).toBe('TOKEN_COVERED');
  });
});

describe('REQ-TS-031 a refused collection changes nothing', () => {
  const poor = () => {
    const { progress } = runOf(world);
    return { progress: { ...progress, knowledge: { ...progress.knowledge, current: 0 } } };
  };
  const light = () => ({ inventory: { ...emptyInventoryState(HERO), capacityKg: 0.0001 } });
  const CASES: [string, THexobjectKey, () => Partial<WorldRun>][] = [
    ['OVERWEIGHT', 'boulder', light],
    ['BAG_FULL', 'boulder', () => ({ inventory: fullBag() })],
    ['INSUFFICIENT_WILL', 'boulder', poor],
    ['NOT_AN_ITEM', MOSSY_ROCK, () => ({})],
  ];

  it.each(CASES)('REQ-TS-031 %s keeps the stack, the bag and the Will', (code, kind, part) => {
    const top = turned(kind, 3);
    const run = runOf(world, part());
    const before = stateOf(run);

    const outcome = take(run, top);

    expect(outcome).toMatchObject({ ok: false, code });
    expect(outcome.events.map(({ type }) => type)).toEqual(
      code === 'INSUFFICIENT_WILL' ? ['WILL_REJECTED'] : [],
    );
    expect(stateOf(run)).toEqual(before);
  });

  it('REQ-TS-021 distance, fog, a hidden token and a wrong tool are refused', () => {
    const top = turned('boulder');
    const sword = mintItem(emptyInventoryState(HERO), 'sword', 1);
    const inventory = emptyInventoryState(HERO);
    const armed = { ...inventory, equip: { ...inventory.equip, weapon: sword } };
    const before = stateOf(runOf(world));

    expect(codeOf(take(runOf(world), top, 'nobody:hand:weapon'))).toBe('INVALID_ACTION');
    expect(codeOf(take(runOf(world, { inventory: armed }), top, sword.id))).toBe('INVALID_ACTION');
    expect(codeOf(take(runOf(world, { inventory: armed }), top, HAND))).toBe('INVALID_ACTION');
    expect(stateOf(runOf(world))).toEqual(before);
    teleportHero(world, parseCoordinateKey('4:8'));
    expect(codeOf(take(runOf(world), top))).toBe('NOT_ADJACENT');
    hideCells(world.map, parseCoordinateKey(FREE));
    expect(codeOf(take(runOf(world), top))).toBe('HIDDEN');
    expect(idsAt(world, FREE)).toEqual([top]);
  });

  it('REQ-TS-021 a concealed coin is not taken', () => {
    put(world, FREE, 'coins');
    const token = accessibleTokenOf(world.map, FIRST)!;
    croupierOf(world.map).changeTokenState(world.map, FIRST, { ...token, concealed: true });

    expect(viewOf(world, FIRST)).toBeUndefined();
    expect(codeOf(take(runOf(world), FIRST))).toBe('HIDDEN');
  });
});

describe('REQ-TS-030 a collectible back over saves', () => {
  it('REQ-TS-030 a waiting back of a played stack is taken after two loads and stays away', () => {
    const top = turned('boulder', 5);

    world = reload(reload(world));
    exploreCells(world.map, parseCoordinateKey(FREE));
    teleportHero(world, parseCoordinateKey(BESIDE));
    expect(actionsOf(world, top)).toEqual(['TAKE']);
    taken(take(runOf(world), top));

    const later = reload(reload(world));
    expect(idsAt(later, FREE)).toEqual(played(1, 2, 3, 4));
    expect(codeOf(take(runOf(later), top))).not.toBe('OK');
  });

  it('REQ-TS-030 a drawn boulder is taken after a load and is not drawn again', () => {
    world = reload(world);
    flipToken(world.map, idAt(BOULDER));
    world = reload(world);
    const at = parseCoordinateKey(BOULDER);
    exploreCells(world.map, at);
    teleportHero(world, parseCoordinateKey('9:2'));

    taken(take(runOf(world), idAt(BOULDER)));

    expect(tokenAt(reload(reload(world)), BOULDER)).toBeNull();
  });
});

it('REQ-TS-031 REQ-TM-090 a resource with TAKE is offered but is no inventory item', () => {
  put(world, FREE, MOSS);
  expect(actionsOf(world, FIRST)).toEqual(['TAKE']);
  expect(codeOf(take(runOf(world), FIRST))).toBe('NOT_AN_ITEM');
});

describe('REQ-TM-074 an item that only the content names', () => {
  it('REQ-TM-074 REQ-TM-092 a feather on the board goes into the bag for its price', () => {
    put(world, FREE, FEATHER);
    const run = runOf(world);

    const outcome = taken(take(run, FIRST));

    expect(heldAmount(outcome.inventory, FEATHER)).toBe(1);
    expect(outcome.progress.knowledge.current).toBe(run.progress.knowledge.current - 2);
    expect(idsAt(world, FREE)).toEqual([]);
  });

  it('REQ-TM-074 REQ-TM-092 the back of a cairn gives a feather and no cairn', () => {
    const top = turned(CAIRN, 3);

    const { inventory } = taken(take(runOf(world), top));

    expect([FEATHER, CAIRN].map((kind) => heldAmount(inventory, kind))).toEqual([1, 0]);
    expect(idsAt(world, FREE)).toEqual(played(1, 2));
  });
});
