import { describe, expect, it, vi } from 'vitest';
import { getPrototype } from '../content';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { MapRegistry, type MapDefinition } from '../registry/world-map-registry';
import { answerEffortStep, requestEffortStep } from './effort-world';
import HexMapModel from '../map/models/hex-map-model';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { deserializeWorldDocument } from './static-board-document';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { placeActorTool } from './tool-ring';
import { game, HERO } from './delve-world-test-setup';
import { testGame } from './game-boards-test-setup';
import { heroCellOf, heroToolActor } from './hero-presence';
import { NO_GEAR } from './hero-sight-test-setup';
import { reloadedWorld, savedBoardOf } from './saved-board-test-setup';
import { tokensOnBoard } from './token-commands';
import { stepByKnowledgeCommand, stepWorld, type WorldRun } from './world-commands';
import { walkWorld, worldReachOf } from './world-walk';
import { PLAIN_WALK } from './world-walk-test-setup';

import { HAND, scene, put, takeBack, ringOf, stateOf, FIRST, SECOND } from './tool-ring-test-setup';
const enabledKinds = vi.hoisted(() => ['hand', 'axe']);

vi.mock('../tools/hero-tools', async (original) => ({
  ...(await original<typeof import('../tools/hero-tools')>()),
  ENABLED_TOOL_KINDS: enabledKinds,
}));

const boardNeighbours = ({ map }: Pick<WorldRun['world'], 'map'>) =>
  getHexNeighbors(heroCellOf({ map })!).filter((hex) => map.tileAt(hex));

describe('REQ-TOOL-15 a tool that is switched off is back with its actor after a load', () => {
  it('REQ-TOOL-15 the ring is empty, the hero walks, and the hand can be placed again', () => {
    const { run } = game();
    expect(put(run, HAND, boardNeighbours(run.world)[0])).toMatchObject({ ok: true });
    const kinds = enabledKinds.splice(0);
    try {
      const world = reloadedWorld(run.world, testGame(new Set([EHexobjectGroup.HERO])));
      expect(tokensOnBoard(world.map).map(({ id }) => id)).toEqual([HERO]);
      const next = { ...run, world, progress: structuredClone(run.progress) };
      next.progress.knowledge.current = 50;
      const [{ at: target }] = worldReachOf(world, next);
      expect(stepWorld(next, target)).toMatchObject({ ok: true });

      enabledKinds.push(...kinds);
      const again = reloadedWorld(world);
      const [cell] = boardNeighbours(again);
      expect(placeActorTool(again.map, heroToolActor(HERO), { toolId: HAND, cell })).toBeNull();
      expect(ringOf(again.map)).toEqual([{ id: HAND, at: cell }]);
    } finally {
      enabledKinds.splice(0, enabledKinds.length, ...kinds);
    }
  });
});

it('REQ-TOOL-28 with no enabled kind the tool list is empty and the hero walks', () => {
  const kinds = enabledKinds.splice(0);
  try {
    const run = scene();
    expect(heroToolActor(HERO).tools).toEqual([]);
    expect(put(run, HAND, FIRST)).toMatchObject({ ok: false, code: 'TOOL_NOT_AVAILABLE' });
    expect(stepWorld(run, FIRST)).toMatchObject({ ok: true });
    expect(heroCellOf(run.world)).toEqual(FIRST);
  } finally {
    enabledKinds.push(...kinds);
  }
});

describe('REQ-TOOL-16 a changed drawing keeps only a tool that still stands in the ring', () => {
  function reloadedOnNewDrawing(blocksHero: boolean) {
    const { run } = game();
    const start = { ...heroCellOf(run.world)! };
    const cell = boardNeighbours(run.world).sort((a, b) => b.rowIndex - a.rowIndex)[0];
    expect(put(run, HAND, cell)).toMatchObject({ ok: true });
    const saved = savedBoardOf(run.world);
    const get = MapRegistry.get.bind(MapRegistry);
    const real = get('silesia');
    const drawing = real.staticDrawing!;
    const redrawn: MapDefinition = {
      ...real,
      staticDrawing: { ...drawing, rows: [...drawing.rows].reverse() },
      create: (options) => {
        const created = real.create(options);
        const cells = created.map.cells.map((tile) =>
          blocksHero && coordinateKey(tile.coordinates) === coordinateKey(start)
            ? { ...tile, cellType: 'water' as const }
            : tile,
        );
        return { ...created, map: new HexMapModel({ ...created.map, cells }) };
      },
    };
    const spy = vi
      .spyOn(MapRegistry, 'get')
      .mockImplementation((key) => (key === 'silesia' ? redrawn : get(key)));
    try {
      const world = deserializeWorldDocument(saved, { sight: NO_GEAR, game: testGame() });
      return { world, start, cell };
    } finally {
      spy.mockRestore();
    }
  }

  it('REQ-TOOL-16 a hero that the load moves away has the tool back', () => {
    const { world, start } = reloadedOnNewDrawing(true);
    expect(heroCellOf(world)).not.toEqual(start);
    expect(ringOf(world.map)).toEqual([]);
  });

  it('REQ-TOOL-16 a tool on a valid place stays', () => {
    const { world, start, cell } = reloadedOnNewDrawing(false);
    expect(heroCellOf(world)).toEqual(start);
    expect(ringOf(world.map)).toEqual([{ id: HAND, at: cell }]);
  });
});

describe('REQ-TOOL-17 one rule says whether the actor may step now', () => {
  it('REQ-TOOL-17 reach is empty with a tool in the ring and the same after TOOL_RETURN', () => {
    const run = scene();
    const before = worldReachOf(run.world, run);
    expect(before.length).toBeGreaterThan(0);
    put(run, HAND, FIRST);
    expect(worldReachOf(run.world, run)).toEqual([]);
    takeBack(run);
    expect(worldReachOf(run.world, run)).toEqual(before);
  });

  it('REQ-TOOL-17 a walk and a knowledge step are refused', () => {
    const run = scene();
    put(run, HAND, FIRST);
    const before = stateOf(run);
    expect(walkWorld(run, SECOND, PLAIN_WALK)).toMatchObject({ ok: false, code: 'TOOL_IN_RING' });
    const { revision } = run.progress.knowledge;
    const action = { kind: 'step' as const, target: SECOND };
    expect(
      stepByKnowledgeCommand(run, {
        type: 'KNOWLEDGE',
        payload: { heroId: HERO, revision, action },
      }),
    ).toMatchObject({ ok: false, code: 'TOOL_IN_RING' });
    expect(stateOf(run)).toEqual(before);
  });

  it('REQ-TOOL-17 an effort request and its answer are refused until TOOL_RETURN', () => {
    const run = scene();
    run.progress.knowledge.current = 0;
    put(run, HAND, FIRST);
    expect(requestEffortStep(run, SECOND)).toMatchObject({ ok: false, code: 'TOOL_IN_RING' });
    takeBack(run);
    const asked = requestEffortStep(run, SECOND);
    if (!asked.ok) throw new Error(asked.code);
    const next = { ...run, progress: asked.progress };
    const { challengeId, answer } = next.progress.effort!.open!;
    put(next, HAND, FIRST);
    const before = stateOf(next);
    for (const given of [answer, answer + 1])
      expect(answerEffortStep(next, { challengeId, answer: given }, PLAIN_WALK)).toMatchObject({
        ok: false,
        code: 'TOOL_IN_RING',
      });
    expect(stateOf(next)).toEqual(before);
    takeBack(next);
    expect(answerEffortStep(next, { challengeId, answer }, PLAIN_WALK)).toMatchObject({ ok: true });
  });
});

describe('REQ-TOOL-22 any token of the actor may enter the ring', () => {
  it('REQ-TOOL-22 a token of another group is placed, turned, loaded and returned', () => {
    const kind = HEXOBJECT_KEYS.HEALTH_BOTTLE;
    expect(getPrototype(kind).groupType).not.toBe(EHexobjectGroup.TOOL);
    enabledKinds.push(kind);
    try {
      const { run } = game();
      const id = `${HERO}:${kind}:weapon`;
      const [first, second] = boardNeighbours(run.world);
      expect(put(run, id, first)).toMatchObject({ ok: true });
      expect(ringOf(run.world.map)).toEqual([{ id, at: first }]);
      expect(put(run, id, second)).toMatchObject({ ok: true });
      expect(ringOf(run.world.map)).toEqual([{ id, at: second }]);
      expect(ringOf(reloadedWorld(run.world).map)).toEqual([{ id, at: second }]);
      expect(takeBack(run)).toMatchObject({ ok: true });
      expect(ringOf(run.world.map)).toEqual([]);
    } finally {
      enabledKinds.pop();
    }
  });
});
