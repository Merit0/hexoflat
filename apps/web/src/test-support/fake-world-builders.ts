import { serializeWorld, type PlayerAggregates, type ServerWorld } from '@hexoflat/engine';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import type { HeroSight } from '@hexoflat/engine/map/hero-fog';
import {
  projectEngagementForClient,
  projectWorldSnapshot,
  revealedCellsOf,
} from '@hexoflat/engine/world/client-projection';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import type { WorldReach } from '@hexoflat/engine/world/server-world';
import { hiddenCellsOf } from '@hexoflat/engine/world/hero-sight-reveal';
import { stepByKnowledgeCommand } from '@hexoflat/engine/world/world-commands';
import { worldReachOf } from '@hexoflat/engine/world/world-walk';
import type { KnowledgeCommand } from '@hexoflat/engine/knowledge/commands';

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

export const clientWorld = (held: ServerWorld, reach: WorldReach = []) =>
  projectWorldSnapshot(serializeWorld(held), 'PLAYER', reach);

export const clientEngagement = (held: ServerWorld) => projectEngagementForClient(held.engagement);

export function fixtureReach(held: ServerWorld, mover: PlayerAggregates): WorldReach {
  return mover.progress.presence?.mapId === held.map.id ? worldReachOf(held, mover) : [];
}

export function fakeKnowledgeStep(
  world: ServerWorld,
  mover: PlayerAggregates,
  command: KnowledgeCommand,
) {
  const hidden = hiddenCellsOf(world.map);
  const outcome = stepByKnowledgeCommand(
    { ...mover, world, heroId: command.payload.heroId, now: Date.now() },
    command,
  );
  return { outcome, revealed: outcome.ok ? revealedCellsOf(outcome.world, hidden, 'PLAYER') : [] };
}
