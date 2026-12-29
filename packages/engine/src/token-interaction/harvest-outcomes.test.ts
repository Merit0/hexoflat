import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { TBackOutcome } from '../abstraction/hexobject-abstraction';
import type * as BackPools from '../content/back-pools.content';
import type * as ContentMap from '../content/content-map';
import { CONTENT } from '../content/content-map';
import { possibleOutcomesOf } from '../content/content-accessors';
import { backFaceFailures } from '../content/validate-two-sided';
import { EHexActionType, type ToolAction } from '../enums/hex-action-type';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import * as outcomes from '../world/back-outcome';
import { COIN_ROCK, HOLLOW_ROCK, TEST_POOLS } from '../world/back-pool-test-setup';
import { FREE, idsAt, played, put } from '../world/drawn-token-test-setup';
import type * as EnabledTokenKinds from '../world/enabled-token-kinds';
import { croupierOf } from '../world/game-boards';
import { tokenOnBoard } from '../world/token-commands';
import { stateOf } from './back-face-test-setup';
import { CAVE_ROCK, PINE } from './harvest-content-test-setup';
import { after, applied, expectRefused, pile } from './harvest-play-test-setup';
import { harvest, toolRun } from './harvest-test-setup';

vi.mock('../content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithHarvest } = await import('./harvest-content-test-setup');
  return { ...original, CONTENT: contentWithHarvest(original.CONTENT) };
});
vi.mock('../content/back-pools.content', async (importOriginal) => {
  const { TEST_POOLS: pools } = await import('../world/back-pool-test-setup');
  return { ...(await importOriginal<typeof BackPools>()), BACK_POOLS: pools };
});
vi.mock('../world/enabled-token-kinds', async (importOriginal) => {
  const { kindsWithHarvest } = await import('./harvest-content-test-setup');
  return kindsWithHarvest(await importOriginal<typeof EnabledTokenKinds>());
});

const { CUT, MINE } = EHexActionType;

describe('REQ-RT-012 REQ-RT-013 a harvest happens once and whole', () => {
  it.each([
    ['a turned rock', COIN_ROCK, 'INVALID_ACTION'],
    ['a removed rock', HOLLOW_ROCK, 'HIDDEN'],
  ] as const)('REQ-RT-012 a stale command on %s changes nothing', (_title, kind, code) => {
    const { world, ids } = pile(kind, 3);
    const { run, pickaxe } = toolRun(world);
    const next = after(run, harvest(run, pickaxe, ids[2], MINE));
    expectRefused(next, () => harvest(next, pickaxe, ids[2], MINE), code);
    expect(tokenOnBoard(world.map, ids[1])?.twoSided).toEqual({ activeFace: 'FRONT' });
  });

  it('REQ-RT-013 a draw that fails after the payment check changes nothing', () => {
    const { world, ids } = pile(COIN_ROCK, 2);
    const { run, pickaxe } = toolRun(world);
    const before = stateOf(run);
    const draw = vi.spyOn(TEST_POOLS['coins-only'].entries, 'map').mockImplementation(() => {
      throw new Error('BROKEN_POOL');
    });
    expect(() => harvest(run, pickaxe, ids[1], MINE)).toThrow('BROKEN_POOL');
    draw.mockRestore();
    expect(stateOf(run)).toEqual(before);
  });

  it('REQ-RT-013 a state that the Croupier refuses changes nothing', () => {
    const { world, ids } = pile(HOLLOW_ROCK, 2);
    const { run, pickaxe } = toolRun(world);
    const before = stateOf(run);
    const change = vi.spyOn(croupierOf(world.map), 'changeTokenState').mockImplementation(() => {
      throw new Error('TOKEN_STATE_REFUSED');
    });
    expect(() => harvest(run, pickaxe, ids[1], MINE)).toThrow('TOKEN_STATE_REFUSED');
    change.mockRestore();
    expect(stateOf(run)).toEqual(before);
  });
});

describe('REQ-RT-007 REQ-RT-017 only the outcomes of the pool', () => {
  function harvestedOutcomes(kind: THexobjectKey, action: ToolAction, times: number) {
    const { world } = pile(kind, 0);
    const seen: TBackOutcome[] = [];
    for (let turn = 0; turn < times; turn += 1) {
      put(world, FREE, kind);
      const [id] = idsAt(world, FREE);
      const promised = outcomes.outcomeOf(tokenOnBoard(world.map, id)!, world.worldSeed);
      const { run, axe, pickaxe } = toolRun(world);
      const outcome = applied(harvest(run, action === CUT ? axe : pickaxe, id, action));
      const { payload } = outcome.events.at(-1) as { payload: { outcome: TBackOutcome } };
      expect(payload.outcome).toEqual(promised);
      expect(outcome.inventory).toEqual(run.inventory);
      seen.push(payload.outcome);
      if (tokenOnBoard(world.map, id)) croupierOf(world.map).removeToken(world.map, id);
    }
    return [...new Set(seen.map((outcome) => JSON.stringify(outcome)))].sort();
  }
  const declared = (kind: THexobjectKey) =>
    possibleOutcomesOf(kind)
      .map((outcome) => JSON.stringify(outcome))
      .sort();

  it.each([
    ['one collectible', COIN_ROCK, MINE],
    ['no EMPTY', CAVE_ROCK, MINE],
    ['only EMPTY', HOLLOW_ROCK, MINE],
    ['items, an entrance and EMPTY', 'rock', MINE],
  ] as const)('REQ-RT-017 a pool with %s gives all it declares and no more', (_t, kind, action) => {
    expect(harvestedOutcomes(kind, action, 60)).toEqual(declared(kind));
  });
});

describe('REQ-RT-015 the old resource fields', () => {
  it('REQ-RT-015 a harvest leaves amount and regrowth alone and grants no yield', () => {
    const { world, ids } = pile(COIN_ROCK, 2);
    const before = structuredClone(ids.map((id) => tokenOnBoard(world.map, id)!));
    const { run, pickaxe } = toolRun(world);
    const outcome = applied(harvest(run, pickaxe, ids[1], MINE));
    const now = ids.map((id) => tokenOnBoard(world.map, id)!);
    const resources = (tokens: typeof now) =>
      tokens.map((token) => 'resource' in token && token.resource);
    expect(resources(now)).toEqual(resources(before));
    expect(outcome.events.map(({ type }) => type)).toEqual(['WILL_SPENT', 'RESOURCE_HARVESTED']);
  });
});

describe('REQ-RT-016 REQ-RT-020 a new resource is content', () => {
  it('REQ-RT-016 the test kinds pass the content check and two kinds share one pool', () => {
    expect(backFaceFailures(CONTENT)).toEqual([]);
    expect(CONTENT[PINE].twoSided).toEqual(CONTENT[COIN_ROCK].twoSided);
  });

  it('REQ-RT-020 the harvest code names no token kind and no tool', () => {
    for (const file of ['./harvest-token.ts', './analyse-interaction.ts', './interact.ts'])
      expect(readFileSync(new URL(file, import.meta.url), 'utf8')).not.toMatch(
        /HEXOBJECT_KEYS|rock|tree|coins|cave|pickaxe|\baxe|yields|regrow|amount/i,
      );
  });

  it('REQ-RT-016 a played id is new for each rock', () => {
    const { world, ids } = pile(HOLLOW_ROCK);
    const { run, pickaxe } = toolRun(world);
    harvest(run, pickaxe, ids[0], MINE);
    put(world, FREE, HOLLOW_ROCK);
    expect([ids, idsAt(world, FREE)]).toEqual([played(1), played(2)]);
  });
});
