import { expect, it, vi } from 'vitest';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { runOf } from '../chests/chest-test-setup';
import { playerActor } from '../actors/actor-command';
import { projectWorldSnapshot } from './client-projection';
import { freeBeside } from './delve-world-test-setup';
import { ENABLED_TOKEN_KINDS } from './enabled-token-kinds';
import type { GameBoards } from './game-boards';
import { productionGame, testGame } from './game-boards-test-setup';
import { heroToolActor, isHeroToken } from './hero-presence';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { savedBoardOf } from './saved-board-test-setup';
import { clientWorldSnapshotSchema } from './server-world';
import { deserializeWorldDocument } from './static-board-document';
import { tokensOnBoard } from './token-commands';
import { placeActorTool } from './tool-ring';
import { actInWorld, stepWorld } from './world-commands';

const enabledKinds = vi.hoisted((): string[] => []);

vi.mock('../tools/hero-tools', async (original) => ({
  ...(await original<typeof import('../tools/hero-tools')>()),
  ENABLED_TOOL_KINDS: enabledKinds,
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
      action: { kind: 'place-tool', toolId: 'hero-1:hand:weapon', cell },
    }),
  ).toMatchObject({ ok: false, code: 'TOOL_NOT_AVAILABLE' });
  expect(ENABLED_TOKEN_KINDS).toEqual(new Set([HEXOBJECT_KEYS.HERO]));
  expect(clientWorldSnapshotSchema.parse(projectWorldSnapshot(world, 'PLAYER', [])).tools).toEqual(
    [],
  );
  expect(stepWorld(run, cell)).toMatchObject({ ok: true });
});

it.each(['silesia', 'cave'] as const)(
  'REQ-TOOL-43 a %s board saved with a hand and without its hero loads with no hand, on and off',
  (locationKey) => {
    const world = createServerWorld(locationKey, 'left', 'seed', 'hero-1', NO_GEAR, testGame());
    const { coordinates: cell } = freeBeside(world);
    enabledKinds.push('hand');
    try {
      const actor = heroToolActor('hero-1');
      expect(placeActorTool(world.map, actor, { toolId: 'hero-1:hand:weapon', cell })).toBeNull();
      const saved = savedBoardOf(world);
      const stacks = saved.stacks
        .map((stack) => ({ ...stack, tokens: stack.tokens.filter((token) => !isHeroToken(token)) }))
        .filter(({ tokens }) => tokens.length > 0);
      expect(stacks.map(({ at }) => at)).toEqual([cell]);
      const loadedTokens = (game: GameBoards) =>
        tokensOnBoard(deserializeWorldDocument({ ...saved, stacks }, { sight: NO_GEAR, game }).map);

      expect(loadedTokens(testGame())).toEqual([]);
      enabledKinds.pop();
      expect(loadedTokens(productionGame())).toEqual([]);
    } finally {
      enabledKinds.splice(0);
    }
  },
);
