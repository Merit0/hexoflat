import { createServerWorld, serializeWorld, type ServerWorld } from '@hexoflat/engine';
import type { HeroSight } from '@hexoflat/engine/map/hero-fog';
import {
  projectDiffsForClient,
  projectEngagementForViewer,
  projectedBoardOf,
  projectWorldForClient,
} from '@hexoflat/engine/world/client-projection';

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
  );
}

export const clientWorld = (held: ServerWorld, heroId: string) =>
  projectWorldForClient(serializeWorld(held), 'PLAYER', heroId);

export const clientEngagement = (held: ServerWorld, heroId: string) =>
  projectEngagementForViewer(held, heroId);

export function clientDiffs(held: ServerWorld, diffs: Parameters<typeof projectDiffsForClient>[0]) {
  return projectDiffsForClient(diffs, projectedBoardOf(held, 'PLAYER'));
}
