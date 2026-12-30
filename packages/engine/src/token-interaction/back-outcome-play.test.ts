import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { heldAmount } from '../aggregates/execute-player-command';
import { runOf } from '../chests/chest-test-setup';
import type * as BackPools from '../content/back-pools.content';
import type * as ContentMap from '../content/content-map';
import { parseCoordinateKey } from '../utils/hex-utils';
import { COIN_BOULDER, EMPTY, HOLLOW_BOULDER, shows } from '../world/back-pool-test-setup';
import {
  FREE,
  idAt,
  idsAt,
  OTHER_TREE,
  played,
  put,
  reload,
  slots,
  tokenAt,
  TREE,
} from '../world/drawn-token-test-setup';
import type * as EnabledTokenKinds from '../world/enabled-token-kinds';
import { exploreCells } from '../world/exploration-test-setup';
import { croupierOf } from '../world/game-boards';
import { teleportHero } from '../world/hero-presence-test-setup';
import { drawnAsBefore, redraw } from '../world/redraw-test-setup';
import type { ServerWorld } from '../world/server-world';
import { accessibleTokenOf, tokenCellOf, tokensOnBoard } from '../world/token-commands';
import { flipToken } from '../world/token-flip';
import type { TravelArrival, TravelOutcome } from '../world/travel-types';
import {
  actionsOf,
  besideCell,
  enter,
  SCHEME,
  stateOf,
  take,
  travelRun,
  viewOf,
} from './back-face-test-setup';

import { writeOutcome } from '../world/back-outcome-test-setup';

vi.mock('../content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithPools } = await import('../world/back-pool-test-setup');
  return { ...original, CONTENT: contentWithPools(original.CONTENT) };
});
vi.mock('../content/back-pools.content', async (importOriginal) => {
  const { TEST_POOLS } = await import('../world/back-pool-test-setup');
  return { ...(await importOriginal<typeof BackPools>()), BACK_POOLS: TEST_POOLS };
});
vi.mock('../world/enabled-token-kinds', async (importOriginal) => {
  const { kindsWithPools } = await import('../world/back-pool-test-setup');
  return kindsWithPools(await importOriginal<typeof EnabledTokenKinds>());
});
vi.mock('../registry/location-key', async (importOriginal) => {
  const { withRedrawnSilesia } = await import('../world/redrawn-location-test-setup');
  return withRedrawnSilesia(importOriginal);
});

afterEach(drawnAsBefore);

const BESIDE = '8:4';
const BESIDE_TREE = '4:5';
const flip = ({ map, worldSeed }: ServerWorld, id: string) => flipToken(map, id, worldSeed);

function arrived(outcome: TravelOutcome): TravelArrival {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome;
}

describe('REQ-TS-047 a drawn collectible of a pool', () => {
  it('REQ-TS-046 REQ-TS-047 the top of five drawn boulders is turned, taken once and stays away', () => {
    redraw({ [FREE]: 'S' }, { S: { hexobjectKey: COIN_BOULDER, instances: 5 } });
    const world = besideCell(FREE, BESIDE);
    const boulders = slots(0, 1, 2, 3, 4);
    const top = boulders[4];
    expect(idsAt(world, FREE)).toEqual(boulders);
    expect(actionsOf(world, top)).toEqual([]);

    expect(flip(world, top)).toEqual({ kind: 'FLIPPED', face: 'BACK' });

    expect(idsAt(world, FREE)).toEqual(boulders);
    expect(viewOf(world, top)).toMatchObject({ kind: COIN_BOULDER, activeKind: 'coins' });
    expect(actionsOf(world, top)).toEqual(['TAKE']);
    const run = runOf(world);
    const outcome = take(run, top);
    if (!outcome.ok) throw new Error(outcome.code);
    expect(heldAmount(outcome.inventory, 'coins')).toBe(1);
    expect(outcome.progress.knowledge.current).toBe(run.progress.knowledge.current - 1);
    expect(take({ ...run, ...outcome }, top)).toMatchObject({ ok: false, code: 'HIDDEN' });

    expect(idsAt(world, FREE)).toEqual(boulders.slice(0, 4));
    expect(accessibleTokenOf(world.map, boulders[0])?.id).toBe(boulders[3]);
    expect(idsAt(reload(reload(world)), FREE)).toEqual(boulders.slice(0, 4));
  });

  it('REQ-TS-037 an empty back refuses every action and changes nothing', () => {
    const world = besideCell(FREE, BESIDE);
    put(world, FREE, HOLLOW_BOULDER);
    const [boulder] = played(1);
    flip(world, boulder);
    const run = travelRun(world);
    const before = stateOf(run);

    expect(take(run, boulder)).toMatchObject({ ok: false, code: 'INVALID_ACTION' });
    expect(enter(run, boulder)).toMatchObject({ ok: false, code: 'INVALID_ACTION' });
    expect(stateOf(run)).toEqual(before);
  });

  it('REQ-TS-045 a refusal is the same for every hidden outcome', () => {
    const answers = [EMPTY, shows('coins'), shows('cave-entrance')].map((outcome) => {
      const world = besideCell(FREE, BESIDE);
      put(world, FREE, 'boulder');
      const [boulder] = played(1);
      writeOutcome(world, boulder, outcome);
      return [take(travelRun(world), boulder), enter(travelRun(world), boulder)];
    });

    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
    expect(answers[0]).toMatchObject([{ code: 'INVALID_ACTION' }, { code: 'INVALID_ACTION' }]);
  });
});

describe('REQ-TS-048 an entrance of a pool', () => {
  const lead = (world: ServerWorld, cell: string, delveProfileId: string) => {
    const token = tokenAt(world, cell)!;
    const back = { construction: { delveProfileId } };
    const twoSided = { ...token.twoSided!, outcome: shows('cave-entrance'), back };
    croupierOf(world.map).changeTokenState(world.map, token.id, { ...token, twoSided });
  };

  function turnedTree(): ServerWorld {
    const world = besideCell(TREE, BESIDE_TREE);
    flip(world, idAt(TREE));
    lead(world, TREE, SCHEME);
    return world;
  }

  it('REQ-TS-046 REQ-TS-048 the hero enters twice, comes back and the tree keeps its cave', () => {
    const world = turnedTree();
    const before = structuredClone(tokenAt(world, TREE)!);
    expect(before.twoSided).toEqual({
      activeFace: 'BACK',
      outcome: shows('cave-entrance'),
      back: { construction: { delveProfileId: SCHEME } },
    });
    expect(actionsOf(world, idAt(TREE))).toEqual(['ENTER']);
    let run = travelRun(world);

    for (let visit = 0; visit < 2; visit += 1) {
      const inside = arrived(enter(run, idAt(TREE)));
      expect(inside.destination.locationKey).toBe('cave');
      expect(tokenAt(world, TREE)).toEqual(before);
      const { map } = inside.destination;
      const exit = tokensOnBoard(map).find(({ hexobjectKey }) => hexobjectKey === 'cave-exit')!;
      exploreCells(map, tokenCellOf(map, exit.id)!.coordinates);
      const cave = { ...run, world: inside.destination, progress: inside.progress };
      const home = arrived(enter(cave, exit.id));
      expect(home.destination).toBe(world);
      run = {
        ...run,
        progress: home.progress,
        loadStored: (key) => (key === 'cave' ? inside.destination : world),
        loadById: (id) => (id === map.id ? inside.destination : world),
      };
      teleportHero(world, parseCoordinateKey(BESIDE_TREE));
    }

    expect(tokenAt(world, TREE)).toEqual(before);
  });

  it('REQ-TS-048 the cave opens after two loads', () => {
    const world = reload(reload(turnedTree()));
    exploreCells(world.map, parseCoordinateKey(TREE));
    teleportHero(world, parseCoordinateKey(BESIDE_TREE));

    expect(arrived(enter(travelRun(world), idAt(TREE))).destination.locationKey).toBe('cave');
  });

  it('REQ-TS-042 two trees of one pool keep their own caves', () => {
    const world = turnedTree();
    lead(world, OTHER_TREE, 'silesia-cave-south');

    const loaded = reload(world);

    expect([TREE, OTHER_TREE].map((cell) => tokenAt(loaded, cell)?.twoSided)).toMatchObject([
      { activeFace: 'BACK', back: { construction: { delveProfileId: SCHEME } } },
      { activeFace: 'FRONT', back: { construction: { delveProfileId: 'silesia-cave-south' } } },
    ]);
  });
});

it('REQ-TS-052 REQ-TS-054 the pool code names no token kind and no tool', () => {
  const sources = [
    '../world/back-outcome.ts',
    '../world/active-behavior.ts',
    '../world/token-flip.ts',
    '../content/back-face-rules.ts',
    '../content/validate-two-sided.ts',
  ].map((path) => readFileSync(new URL(path, import.meta.url), 'utf8'));
  for (const source of sources)
    expect(source).not.toMatch(
      /HEXOBJECT_KEYS|boulder|tree|coins|cave|diamond|pickaxe|\baxe|RESOURCE/i,
    );
});
