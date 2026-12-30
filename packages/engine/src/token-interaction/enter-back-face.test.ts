import { describe, expect, it, vi } from 'vitest';
import type * as ContentMap from '../content/content-map';
import { delveProfileOf } from '../content/delves';
import { emptyDelves, openDelve } from '../delves/delve-record';
import { hexDistance, parseCoordinateKey } from '../utils/hex-utils';
import {
  CAVE,
  FREE,
  HERO,
  idAt,
  idsAt,
  kindsOn,
  OTHER_TREE,
  played,
  put,
  reload,
  silesia,
  tokenAt,
  TREE,
} from '../world/drawn-token-test-setup';
import type * as EnabledTokenKinds from '../world/enabled-token-kinds';
import { exploreCells } from '../world/exploration-test-setup';
import { GameBoards } from '../world/game-boards';
import { heroCellOf } from '../world/hero-presence';
import { createServerWorldWithoutHero, teleportHero } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import type { ServerWorld } from '../world/server-world';
import { tokenCellOf, tokensOnBoard } from '../world/token-commands';
import { withTokensLaidOut } from '../world/token-layout';
import { flipToken } from '../world/token-flip';
import { travelWorld } from '../world/travel';
import type { TravelArrival, TravelOutcome } from '../world/travel-types';
import { TWO_WAY_GATE } from '../world/two-sided-test-setup';
import {
  actionsOf,
  besideCell,
  enter,
  SCHEME,
  stateOf,
  take,
  travelRun,
  viewOf,
  writeScheme,
} from './back-face-test-setup';

vi.mock('../content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithTwoSides } = await import('../world/two-sided-test-setup');
  return { ...original, CONTENT: contentWithTwoSides(original.CONTENT) };
});
vi.mock('../world/enabled-token-kinds', async (importOriginal) => {
  const { kindsWithItems } = await import('../world/two-sided-test-setup');
  return kindsWithItems(await importOriginal<typeof EnabledTokenKinds>());
});

const [GATE] = played(1);
const BESIDE_TREE = '4:5';

function arrived(outcome: TravelOutcome): TravelArrival {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome;
}
const codeOf = ({ ok, ...rest }: { ok: boolean; code?: string }) => (ok ? 'OK' : rest.code);

function besideCampGate(): ServerWorld {
  const { map } = silesia();
  const camp = createServerWorldWithoutHero(
    'camping',
    'camp',
    'seed',
    HERO,
    NO_GEAR,
    GameBoards.ofBoard(map),
  );
  return withTokensLaidOut(camp, 'DRAWN');
}

function treeCave(): ServerWorld {
  const world = besideCell(TREE, BESIDE_TREE);
  writeScheme(world, idAt(TREE), SCHEME);
  flipToken(world.map, idAt(TREE));
  return world;
}

describe('REQ-TS-024 a cave entrance on the back of a tree', () => {
  it('REQ-TS-024 the hero enters the cave, comes back beside the tree and the tree stays', () => {
    const world = treeCave();
    const before = structuredClone(tokenAt(world, TREE));
    const run = travelRun(world);
    const will = run.progress.knowledge.current;
    expect(actionsOf(world, idAt(TREE))).toEqual(['ENTER']);

    const inside = arrived(enter(run, idAt(TREE)));

    expect(inside.destination.locationKey).toBe('cave');
    expect(inside.progress.knowledge.current).toBe(will - 2);
    expect(tokenAt(world, TREE)).toEqual(before);
    const { map } = inside.destination;
    const exit = tokensOnBoard(map).find(({ hexobjectKey }) => hexobjectKey === 'cave-exit')!;
    exploreCells(map, tokenCellOf(map, exit.id)!.coordinates);

    const back = arrived(
      enter({ ...run, world: inside.destination, progress: inside.progress }, exit.id),
    );

    expect(back.destination).toBe(world);
    expect(hexDistance(heroCellOf(world)!, parseCoordinateKey(TREE))).toBe(1);
    expect(actionsOf(world, idAt(TREE))).toEqual(['ENTER']);
  });

  it('REQ-TS-022 a back opens the same cave visit as a drawn entrance of its cell', () => {
    const world = treeCave();
    const visit = arrived(enter(travelRun(world), idAt(TREE))).progress.delves;
    const { delves } = openDelve(emptyDelves(), {
      heroId: HERO,
      entranceId: 'silesia.5:5',
      secret: world.worldSeed,
      profile: delveProfileOf(SCHEME),
    });

    expect(visit).toEqual(delves);
  });

  it('REQ-TS-030 the back keeps its cave over two loads', () => {
    const world = reload(reload(treeCave()));
    exploreCells(world.map, parseCoordinateKey(TREE));
    teleportHero(world, parseCoordinateKey(BESIDE_TREE));

    expect(arrived(enter(travelRun(world), idAt(TREE))).destination.locationKey).toBe('cave');
  });

  it('REQ-TS-025 two trees with one back definition keep their own caves', () => {
    const world = treeCave();
    writeScheme(world, idAt(OTHER_TREE), 'silesia-cave-south');
    const schemes = [TREE, OTHER_TREE].map(
      (cell) => tokenAt(reload(world), cell)?.twoSided?.back?.construction.delveProfileId,
    );

    expect(schemes).toEqual([SCHEME, 'silesia-cave-south']);
    expect(tokenAt(world, OTHER_TREE)?.twoSided?.activeFace).toBe('FRONT');
  });

  it('REQ-TS-022 a back without a cave fails as a drawn entrance without one', () => {
    const world = besideCell(TREE, BESIDE_TREE);
    flipToken(world.map, idAt(TREE));

    expect(enter(travelRun(world), idAt(TREE))).toMatchObject({
      ok: false,
      code: 'UNKNOWN_DELVE_PROFILE',
    });
  });

  it('REQ-TS-027 a tree with a cave on its back still holds one token', () => {
    const world = treeCave();

    expect(() => put(world, TREE, 'tree')).toThrow('REFUSED');
    expect(kindsOn(world, TREE)).toEqual(['tree']);
  });
});

describe('REQ-TS-021 TF-F07 the price and the effect come from the shown side', () => {
  const gateBeside = (): ServerWorld => {
    const world = besideCell(FREE, '3:4');
    put(world, FREE, TWO_WAY_GATE);
    writeScheme(world, GATE, SCHEME);
    return world;
  };

  it('REQ-TS-018 REQ-TS-021 the front leads to the camp for 3, the back to the cave for 2', () => {
    const camp = besideCampGate();
    const front = gateBeside();
    const run = { ...travelRun(front), loadStored: () => camp };
    const will = run.progress.knowledge.current;
    const toCamp = arrived(enter(run, GATE));
    expect([toCamp.destination.locationKey, toCamp.progress.knowledge.current]).toEqual([
      'camping',
      will - 3,
    ]);

    const turned = gateBeside();
    flipToken(turned.map, GATE);
    const toCave = arrived(enter(travelRun(turned), GATE));

    expect([toCave.destination.locationKey, toCave.progress.knowledge.current]).toEqual([
      'cave',
      will - 2,
    ]);
    expect(idsAt(turned, FREE)).toEqual([GATE]);
  });

  it('REQ-TS-021 no Will leaves the hero, the token and the board as they were', () => {
    const world = gateBeside();
    flipToken(world.map, GATE);
    const run = travelRun(world);
    run.progress.knowledge.current = 1;
    const before = stateOf(run);

    expect(enter(run, GATE)).toMatchObject({ ok: false, code: 'INSUFFICIENT_WILL' });
    expect(stateOf(run)).toEqual(before);
  });

  it('REQ-TS-021 an action of the other side is refused after a flip', () => {
    const world = besideCell(FREE, '3:4');
    put(world, FREE, 'boulder');
    const run = travelRun(world);

    flipToken(world.map, GATE);
    expect(codeOf(enter(run, GATE))).toBe('INVALID_ACTION');
    flipToken(world.map, GATE);
    expect(codeOf(take(run, GATE))).toBe('INVALID_ACTION');
  });

  it('REQ-TS-021 the older gate travel reads the shown side too', () => {
    const world = gateBeside();
    const via = { kind: 'gate', coordinates: parseCoordinateKey(FREE) } as const;
    expect(codeOf(travelWorld(travelRun(world), via))).toBe('NOT_A_GATE');

    flipToken(world.map, GATE);
    const run = travelRun(world);
    const outcome = arrived(travelWorld(run, via));

    expect(outcome.destination.locationKey).toBe('cave');
    expect(outcome.progress.knowledge.current).toBe(run.progress.knowledge.current - 2);
  });
});

it('REQ-TS-032 a drawn cave entrance beside two-sided kinds keeps its view and its entry', () => {
  const world = besideCell(CAVE, '11:3');
  expect(viewOf(world, idAt(CAVE))).toEqual({
    id: idAt(CAVE),
    kind: 'cave-entrance',
    coordinates: parseCoordinateKey(CAVE),
    options: ['weapon', 'shield'].map((slot) => ({
      toolId: `${HERO}:hand:${slot}`,
      action: 'ENTER',
    })),
  });
  expect(arrived(enter(travelRun(world), idAt(CAVE))).destination.locationKey).toBe('cave');
});
