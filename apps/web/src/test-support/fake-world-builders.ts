import { serializeWorld, type ServerWorld } from '@hexoflat/engine';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import type { HeroSight } from '@hexoflat/engine/map/hero-fog';
import {
  projectDiffsForClient,
  projectEngagementForClient,
  projectedBoardOf,
  projectWorldForClient,
} from '@hexoflat/engine/world/client-projection';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';

export function freshFakeWorld(
  location: string,
  hero: { heroId: string; inventory: { state: HeroSight } },
): ServerWorld {
  const key = location as Parameters<typeof createServerWorld>[0];
  return createServerWorld(
    key,
    crypto.randomUUID(),
    'fake-seed',
    hero.heroId,
    hero.inventory.state,
    testGame(),
  );
}

export const clientWorld = (held: ServerWorld) =>
  projectWorldForClient(serializeWorld(held), 'PLAYER');

export const clientEngagement = (held: ServerWorld) => projectEngagementForClient(held.engagement);

export function clientDiffs(held: ServerWorld, diffs: Parameters<typeof projectDiffsForClient>[0]) {
  return projectDiffsForClient(diffs, projectedBoardOf(held, 'PLAYER'));
}
