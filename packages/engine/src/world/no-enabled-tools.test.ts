import { expect, it, vi } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { runOf } from '../chests/chest-test-setup';
import { playerActor } from '../actors/actor-command';
import { projectWorldSnapshot } from './client-projection';
import { freeBeside } from './delve-world-test-setup';
import { ENABLED_TOKEN_KINDS } from './enabled-token-kinds';
import { productionGame } from './game-boards-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { clientWorldSnapshotSchema } from './server-world';
import { actInWorld, stepWorld } from './world-commands';

vi.mock('../tools/hero-tools', async (original) => ({
  ...(await original<typeof import('../tools/hero-tools')>()),
  ENABLED_TOOL_KINDS: [],
}));

it('REQ-TOOL-14 without enabled tools TOOL_PLACE is refused, the snapshot is valid and the hero walks', () => {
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

  expect(
    actInWorld(run, {
      actor: playerActor('hero-1'),
      action: { kind: 'place-tool', toolId: 'hero-1:hand', cell },
    }),
  ).toMatchObject({ ok: false, code: 'TOOL_NOT_AVAILABLE' });
  expect(ENABLED_TOKEN_KINDS).toEqual(new Set([EHexobjectGroup.HERO]));
  expect(clientWorldSnapshotSchema.parse(projectWorldSnapshot(world, 'PLAYER', [])).tools).toEqual(
    [],
  );
  expect(stepWorld(run, cell)).toMatchObject({ ok: true });
});
