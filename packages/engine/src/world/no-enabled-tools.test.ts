import { expect, it, vi } from 'vitest';
import { runOf } from '../chests/chest-test-setup';
import { projectWorldSnapshot } from './client-projection';
import { freeBeside } from './delve-world-test-setup';
import { productionGame } from './game-boards-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { clientWorldSnapshotSchema } from './server-world';
import { stepWorld } from './world-commands';

vi.mock('../tools/hero-tools', async (original) => ({
  ...(await original<typeof import('../tools/hero-tools')>()),
  ENABLED_TOOL_KINDS: [],
}));

it('REQ-TOOL-14 without enabled tools the snapshot is valid, its list is empty and the hero walks', () => {
  const world = createServerWorld(
    'silesia',
    'toolless',
    'seed',
    'hero-1',
    NO_GEAR,
    productionGame(),
  );
  const run = runOf(world);
  run.progress.knowledge.current = 50;
  const cell = freeBeside(world).coordinates;

  expect(clientWorldSnapshotSchema.parse(projectWorldSnapshot(world, 'PLAYER', [])).tools).toEqual(
    [],
  );
  expect(stepWorld(run, cell)).toMatchObject({ ok: true });
});
