import { describe, expect, it } from 'vitest';
import { claimCampChest } from '../aggregates/claim-camp-chest';
import { emptyProgressState } from '../aggregates/progress-state';
import { emptyInventoryState } from '../inventory/inventory-state';
import { planClaim } from '../quests/quest-log';
import { AT_BOARD } from '../quests/quest-test-setup';
import { traderView } from '../trade/trader-view';
import { createServerWorld } from '../world/hero-presence-test-setup';
import { sourceIdContainsSeed } from './factory/token-factory';
import { isTokenType } from './game-tokens';
import type { ItemToken } from './token-schema';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { testGame } from '../world/game-boards-test-setup';
import { tokenOn } from '../world/token-commands';

const HERO = 'hero-1';
const EXPEDITION_SEED = '7c1f0a9e5b3d48e2a6c4f1b9d0e8a7c3';
const RNG_SEED = '2b8e4d1c9f0a7e6b5c3d2a1f0e9d8c7b';
const OTHER_RNG_SEED = '9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d';

function expectNoSeedIn(tokens: readonly ItemToken[], seeds: readonly string[]) {
  expect(tokens.length).toBeGreaterThan(0);
  for (const token of tokens)
    for (const seed of seeds) expect(sourceIdContainsSeed(token.id, seed), token.id).toBe(false);
}

function campChestTokens(rngSeed: string): ItemToken[] {
  const result = claimCampChest(emptyInventoryState(HERO), emptyProgressState(HERO), 0, rngSeed);
  if (!result.ok) throw new Error(result.reason);
  return result.inventory.stash.cells.flatMap((cell) => (cell?.token ? [cell.token] : []));
}

function worldOf(mapId: string) {
  return createServerWorld('cave', mapId, EXPEDITION_SEED, HERO, NO_GEAR, testGame());
}

describe('LG5f a token id never carries a seed', () => {
  it.skip('cave chest: chest:<mapId>.<c-r>, no world or expedition seed @needs-tokens:drawn', () => {
    const worlds = Array.from({ length: 40 }, (_, index) =>
      worldOf(`1f2e3d4c-0000-4000-8000-${String(index).padStart(12, '0')}`),
    );
    for (const world of worlds) {
      const tokens = world.map.cells.flatMap((tile) =>
        (tokenOn(world.map, tile)?.container?.contents ?? [])
          .flat()
          .flatMap((drop) => (drop.token ? [drop.token] : [])),
      );
      for (const token of tokens) {
        expect(token.id.startsWith(`chest:${world.map.id}.`)).toBe(true);
        expect(sourceIdContainsSeed(token.id, world.worldSeed)).toBe(false);
        expect(sourceIdContainsSeed(token.id, EXPEDITION_SEED)).toBe(false);
      }
    }
    expect(
      worlds.some((world) => world.map.cells.some((tile) => tokenOn(world.map, tile)?.container)),
    ).toBe(true);
  });

  it('camp chest, quest reward and trader goods: no server secret', () => {
    expectNoSeedIn(campChestTokens(RNG_SEED), [RNG_SEED]);
    const progress = emptyProgressState(HERO);
    progress.quests.active = [{ questId: 'woodcutter', progress: 10, state: 'ready' }];
    const plan = planClaim(progress, emptyInventoryState(HERO), 'woodcutter', {
      ...AT_BOARD,
      rngSeed: RNG_SEED,
    });
    if (!plan.ok) throw new Error('claim refused');
    const rewards = plan.inventory!.bag.flatMap((cell) => (cell?.token ? [cell.token] : []));
    expectNoSeedIn(rewards, [RNG_SEED]);
    const goods = traderView(emptyProgressState(HERO), 'ilva', RNG_SEED).goods.flatMap((good) =>
      good?.token && isTokenType(good.key) ? [good.token] : [],
    );
    for (const token of goods) expect(sourceIdContainsSeed(token.id, RNG_SEED)).toBe(false);
  });
});

describe('LG5f token values follow the server secret', () => {
  it('camp chest: the same secret gives the same tokens, another secret other tokens', () => {
    const first = campChestTokens(RNG_SEED);
    expect(campChestTokens(RNG_SEED)).toEqual(first);
    const other = campChestTokens(OTHER_RNG_SEED);
    expect(other.map((token) => token.id)).toEqual(first.map((token) => token.id));
    expect(other).not.toEqual(first);
  });
});
