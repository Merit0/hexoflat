import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPrototype } from '../content';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { MapRegistry, type MapDefinition } from '../registry/world-map-registry';
import { answerEffortStep, requestEffortStep } from './effort-world';
import HexMapModel from '../map/models/hex-map-model';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { putObject } from '../chests/chest-test-setup';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { ActorTool } from '../tools/hero-tools';
import { croupierOf, GameBoards } from './game-boards';
import { deserializeWorldDocument } from './static-board-document';
import { coordinateKey, getHexNeighbors, hexDistance } from '../utils/hex-utils';
import { placeActorTool, toolInRingOf } from './tool-ring';
import { game, HERO } from './delve-world-test-setup';
import { testGame } from './game-boards-test-setup';
import { heroCellOf, heroMayStep, heroToolActor, isHeroToken } from './hero-presence';
import { NO_GEAR } from './hero-sight-test-setup';
import type { SavedBoard } from './saved-board';
import { reloadedWorld, savedBoardOf } from './saved-board-test-setup';
import { tokenAtHex, tokensOnBoard } from './token-commands';
import { stepByKnowledgeCommand, stepWorld, type WorldRun } from './world-commands';
import { walkWorld, worldReachOf } from './world-walk';
import { PLAIN_WALK } from './world-walk-test-setup';

import {
  AXE,
  HAND,
  scene,
  put,
  takeBack,
  ringOf,
  stateOf,
  FIRST,
  SECOND,
} from './tool-ring-test-setup';
const enabledKinds = vi.hoisted(() => ['hand', 'axe']);
const carried = vi.hoisted((): ActorTool[] => []);

vi.mock('../tools/hero-tools', async (original) => {
  const tools = await original<typeof import('../tools/hero-tools')>();
  return {
    ...tools,
    ENABLED_TOOL_KINDS: enabledKinds,
    toolsOf: (...of: Parameters<typeof tools.toolsOf>) => [...tools.toolsOf(...of), ...carried],
  };
});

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

describe('REQ-TOOL-46 a token with an ordinary id is a tool only above a cell', () => {
  const CARRIED: ActorTool = { id: 'play:t5', kind: 'hand', slot: 'weapon' };
  beforeEach(() => void carried.push(CARRIED));
  afterEach(() => void carried.splice(0));

  it('REQ-TOOL-46 it is placed in the ring, saved and loaded, and stays in the ring', () => {
    const { run } = game();
    const [cell] = boardNeighbours(run.world);
    expect(put(run, CARRIED.id, cell)).toMatchObject({ ok: true });

    const { map } = reloadedWorld(run.world);

    expect(toolInRingOf(map, heroToolActor(HERO))).toBe(CARRIED.id);
    expect(GameBoards.ofBoard(map).tokens.placeOf(CARRIED.id)).toMatchObject({
      at: cell,
      level: 'above',
    });
    expect(tokenAtHex(map, cell)).toBeNull();
    expect(heroMayStep({ map })).toBe(false);
  });

  it('REQ-TOOL-46 the same token on a cell is an ordinary token before and after a load', () => {
    const { run } = game();
    const [cell] = boardNeighbours(run.world);
    const token = HexObjectFactory.create(CARRIED.id, CARRIED.kind);
    croupierOf(run.world.map).placeToken(run.world.map, cell, token);

    for (const { map } of [run.world, reloadedWorld(run.world)]) {
      expect(toolInRingOf(map, heroToolActor(HERO))).toBeNull();
      expect(tokenAtHex(map, cell)?.id).toBe(CARRIED.id);
      expect(heroMayStep({ map })).toBe(true);
    }
  });
});

describe('REQ-TOOL-47 a saved token above a cell needs its actor, its list and its ring', () => {
  const FAR = 3;

  function savedAbove(id: string, distance = 1) {
    const { run } = game();
    const { map } = run.world;
    const from = heroCellOf(run.world)!;
    const cell = map.cells.find(({ coordinates }) => hexDistance(from, coordinates) === distance)!;
    const hand = HexObjectFactory.create(id, HEXOBJECT_KEYS.HAND);
    croupierOf(map).placeToken(map, cell.coordinates, hand, 'above');
    return savedBoardOf(run.world);
  }
  const loadedIds = (saved: SavedBoard) =>
    tokensOnBoard(deserializeWorldDocument(saved, { sight: NO_GEAR, game: testGame() }).map).map(
      ({ id }) => id,
    );

  it('REQ-TOOL-47 an owned token in the ring of its actor stays', () => {
    expect(loadedIds(savedAbove(HAND))).toEqual([HERO, HAND]);
  });

  it('REQ-TOOL-47 a token that is switched off gets no place', () => {
    const saved = savedAbove(HAND);
    const kinds = enabledKinds.splice(0);
    try {
      expect(loadedIds(saved)).toEqual([HERO]);
    } finally {
      enabledKinds.push(...kinds);
    }
  });

  it('REQ-TOOL-47 a token that nobody on the board owns gets no place', () => {
    expect(loadedIds(savedAbove('hero-2:hand:weapon'))).toEqual([HERO]);
    expect(loadedIds(savedAbove('play:t5'))).toEqual([HERO]);
  });

  it('REQ-TOOL-47 a token off the ring of its actor gets no place', () => {
    expect(loadedIds(savedAbove(HAND, FAR))).toEqual([HERO]);
  });

  it('REQ-TOOL-47 a token without its actor on the board gets no place', () => {
    const saved = savedAbove(HAND);
    const stacks = saved.stacks.filter(({ tokens }) => !tokens.some(isHeroToken));
    expect(loadedIds({ ...saved, stacks })).toEqual([]);
  });
});

it('REQ-TOOL-48 any tool stands above an occupied cell and turns to another one', () => {
  const run = scene();
  for (const cell of [FIRST, SECOND]) putObject(run.world, cell, HEXOBJECT_KEYS.ROCK);

  expect(put(run, AXE, FIRST)).toMatchObject({ ok: true });
  expect(put(run, AXE, SECOND)).toMatchObject({ ok: true });

  expect(ringOf(run.world.map)).toEqual([{ id: AXE, at: SECOND }]);
  expect(tokenAtHex(run.world.map, SECOND)?.hexobjectKey).toBe(HEXOBJECT_KEYS.ROCK);
});
