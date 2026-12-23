import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { DomainEvent } from '@hexoflat/engine';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import type { EffortChallengeView } from '@hexoflat/engine/effort/effort-state';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { commandJournal } from '../db/schema';
import { ensureExpedition } from '../expedition/expedition-store';
import { loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import {
  readStoredWorld,
  onHeldMap,
  placeHeroIn,
  revealedConnector,
  storeHeroOn,
  withLoadedTestCell,
} from './world-test-support';
import { WorldService, worldResponseSchema, type WorldResponse } from './world.service';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { heroCellOf } from '@hexoflat/engine/world/hero-presence';
import {
  exploreBoard,
  exploreCells,
  isExplored,
} from '@hexoflat/engine/world/exploration-test-setup';

type Hex = { columnIndex: number; rowIndex: number };
type Projected = Omit<ProgressState, 'effort'> & { effortChallenge?: EffortChallengeView };

function keysIn(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => keysIn(item, found));
  else if (value && typeof value === 'object')
    for (const [key, inner] of Object.entries(value)) {
      found.add(key);
      keysIn(inner, found);
    }
  return found;
}

function solve({ question: { operation, lhs, rhs } }: EffortChallengeView): number {
  return operation === 'multiply' ? lhs * rhs : lhs / rhs;
}

describe.skipIf(!inject('dbAvailable'))('effort steps on the server (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => kit.close());

  async function newHero(locationKey = 'silesia', will = 0) {
    const { userId, heroId } = await kit.newPlayer();
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    await placeHeroIn(world, userId, heroId, locationKey);
    const player = { userId, heroId, expeditionId };
    await kit.db.transaction(async (tx) => {
      const { progress } = await loadAggregatesForUpdate(tx, heroId, ['progress']);
      const state = structuredClone(progress!.state);
      state.knowledge.current = will;
      await saveAggregate(tx, heroId, 'progress', progress!.revision, state);
    });
    return player;
  }
  type Player = Awaited<ReturnType<typeof newHero>>;

  async function progressOf({ userId, heroId }: Player) {
    const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return { ...progress, state: progress.state as Projected };
  }

  async function storedOf({ heroId }: Player) {
    const { progress } = await kit.db.transaction((tx) =>
      loadAggregatesForUpdate(tx, heroId, ['progress']),
    );
    return progress!.state;
  }

  async function heldWorld(player: Player) {
    const { state } = await progressOf(player);
    return readStoredWorld(kit.db, player.expeditionId, state.presence!.mapId);
  }

  async function revealRoute(player: Player) {
    const held = await heldWorld(player);
    exploreBoard(held.map);
    await storeHeroOn(kit.db, player, held, { columnIndex: 5, rowIndex: 8 });
    return {
      first: { columnIndex: 6, rowIndex: 8 },
      second: { columnIndex: 7, rowIndex: 8 },
      target: { columnIndex: 8, rowIndex: 8 },
    };
  }

  async function freeHexes(player: Player): Promise<Hex[]> {
    const held = await heldWorld(player);
    return getHexNeighbors(heroCellOf(held)!).filter((hex) =>
      held.map.cells.some(
        (tile) =>
          tile.coordinates.columnIndex === hex.columnIndex &&
          tile.coordinates.rowIndex === hex.rowIndex &&
          isExplored(held.map, tile.coordinates) &&
          tile.cellType === 'ground' &&
          tokenIdOn(held.map, tile) === null,
      ),
    );
  }

  async function command(player: Player, type: string, payload: Record<string, unknown>) {
    const { heroId } = player;
    const { revision, state } = await progressOf(player);
    return {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, state) } },
    };
  }

  function expectNoAnswer(value: unknown) {
    expect([...keysIn(value)]).not.toContain('answer');
    expect([...keysIn(value)]).not.toContain('effort');
  }

  async function execute(player: Player, sent: Awaited<ReturnType<typeof command>>) {
    const response: WorldResponse = await world.execute(player.userId, sent);
    expectNoAnswer(response);
    expectNoAnswer(await kit.service.snapshot(player.userId, player.heroId));
    expectNoAnswer(await world.snapshot(player.userId, player.heroId));
    return response;
  }

  async function send(player: Player, type: string, payload: Record<string, unknown>) {
    return execute(player, await command(player, type, payload));
  }

  async function ask(player: Player, target?: Hex) {
    const hex = target ?? (await freeHexes(player))[0];
    const response = await send(player, 'REQUEST_EFFORT_STEP', { target: hex });
    const challenge = (await progressOf(player)).state.effortChallenge!;
    return { response, challenge, target: hex };
  }

  const types = (response: { events: DomainEvent[] }) => response.events.map(({ type }) => type);

  it('REQ-DELVE-020 a correct answer moves the hero for 0 Will and the answer is never sent', async () => {
    const player = await newHero();
    const { response, challenge, target } = await ask(player);
    expect(response.result).toBe('applied');
    expect(response.events.at(-1)).toEqual({
      type: 'EFFORT_CHALLENGE_ISSUED',
      payload: { heroId: player.heroId, ...challenge },
    });
    const stored = (await storedOf(player)).effort!.open!;
    expect(stored.answer).toBe(solve(challenge));

    const before = (await progressOf(player)).state;
    const moved = await send(player, 'ANSWER_EFFORT_STEP', {
      challengeId: challenge.challengeId,
      answer: solve(challenge),
    });
    expect(moved.result).toBe('applied');
    expect(types(moved)).toEqual(['HERO_MOVED', 'FOG_REVEALED']);
    expect(moved.hero?.coordinates).toEqual(target);
    expect(moved.walk).toEqual({
      stopReason: 'TARGET_REACHED',
      steps: [{ coordinates: target, revealed: moved.revealed }],
    });
    expect(moved.revealed.length).toBeGreaterThan(0);
    const { state } = await progressOf(player);
    expect(state).toMatchObject({
      steps: before.steps + 1,
      knowledge: { current: 0 },
      presence: { coordinates: target },
    });
    expect(state.day?.willSpent).toBe(before.day?.willSpent);
    expect(state).not.toHaveProperty('effortChallenge');
    expect(heroCellOf(await heldWorld(player))).toEqual(target);
  });

  it('REQ-MOVE-19 a correct answer on a connector returns the neighbour snapshot', async () => {
    const player = await newHero();
    const held = await heldWorld(player);
    const { exit, approach } = revealedConnector(held, 'W');
    exploreCells(held.map, approach.coordinates);
    await storeHeroOn(kit.db, player, held, approach.coordinates);
    const { challenge } = await ask(player, exit.coordinates);
    const before = (await progressOf(player)).state;

    const moved = await send(player, 'ANSWER_EFFORT_STEP', {
      challengeId: challenge.challengeId,
      answer: solve(challenge),
    });

    expect(moved).toMatchObject({
      result: 'applied',
      revealed: [],
      walk: { stopReason: 'MAP_CONNECTOR', steps: [{ coordinates: exit.coordinates }] },
      hero: { locationKey: 'silesia-west' },
      travel: { locationKey: 'silesia-west', world: { boardId: moved.hero!.mapId } },
    });
    expect(moved.reach?.length).toBeGreaterThan(0);
    expect(moved.reach).toEqual(moved.travel?.world.reach);
    expect(await world.snapshot(player.userId, player.heroId)).toMatchObject(moved.travel!.world);
    const { state } = await progressOf(player);
    expect(state).toMatchObject({
      steps: before.steps + 1,
      paidSteps: before.paidSteps,
      knowledge: { current: 0 },
    });
    expect(state.effortChallenge).toBeUndefined();
    expect((await storedOf(player)).effort?.open).toBeNull();
  });

  it('REQ-MOVE-27 replays a correct effort answer that crossed without moving again', async () => {
    const player = await newHero();
    const held = await heldWorld(player);
    const { exit, approach } = revealedConnector(held, 'W');
    exploreCells(held.map, approach.coordinates);
    await storeHeroOn(kit.db, player, held, approach.coordinates);
    const { challenge } = await ask(player, exit.coordinates);
    const sent = await command(player, 'ANSWER_EFFORT_STEP', {
      challengeId: challenge.challengeId,
      answer: solve(challenge),
    });
    const first = await execute(player, sent);

    const replay = await execute(player, sent);

    expect(first).toMatchObject({ result: 'applied', travel: { locationKey: 'silesia-west' } });
    expect(replay).toMatchObject({
      result: 'applied',
      replayed: true,
      walk: first.walk,
      travel: first.travel,
      hero: first.hero,
      aggregates: first.aggregates,
    });
  });

  it('REQ-MOVE-22 journals a step refused after a correct effort answer', async () => {
    const player = await newHero();
    const { challenge, target } = await ask(player);
    const held = await heldWorld(player);
    using blocked = withLoadedTestCell(held.map.id, target, { cellType: 'water' });
    const before = await storedOf(player);
    const sent = await command(player, 'ANSWER_EFFORT_STEP', {
      challengeId: challenge.challengeId,
      answer: solve(challenge),
    });

    const rejected = await execute(player, sent);

    expect(blocked).toHaveBeenCalled();
    expect(rejected).toMatchObject({
      result: 'rejected',
      code: 'BLOCKED',
      at: target,
      walk: { stopReason: 'STEP_REFUSED', code: 'BLOCKED', steps: [], at: target },
    });
    const [row] = await kit.db
      .select()
      .from(commandJournal)
      .where(eq(commandJournal.commandId, sent.commandId));
    expect(row.events).toContainEqual({
      type: 'WORLD_MOVEMENT_RECEIPT',
      payload: { walk: rejected.walk, hero: rejected.hero, revealed: [] },
    });
    expect(await storedOf(player)).toEqual(before);
  });

  it('REQ-DELVE-020 a wrong answer keeps the hero in place and sends a new question', async () => {
    const player = await newHero();
    const from = heroCellOf(await heldWorld(player));
    const { challenge, target } = await ask(player);
    const before = (await progressOf(player)).state;
    const missed = await send(player, 'ANSWER_EFFORT_STEP', {
      challengeId: challenge.challengeId,
      answer: solve(challenge) + 1,
    });
    expect(missed.result).toBe('applied');
    expect(types(missed)).toEqual(['EFFORT_ANSWER_WRONG', 'EFFORT_CHALLENGE_ISSUED']);
    expect(missed.walk).toBeUndefined();
    expect(missed.travel).toBeUndefined();
    expect(heroCellOf(await heldWorld(player))).toEqual(from);
    const { state } = await progressOf(player);
    expect(state).toMatchObject({
      steps: before.steps,
      paidSteps: before.paidSteps,
      knowledge: before.knowledge,
      presence: before.presence,
    });
    const next = state.effortChallenge!;
    expect(next.challengeId).not.toBe(challenge.challengeId);
    expect(next.target).toEqual(target);
    const stale = await send(player, 'ANSWER_EFFORT_STEP', {
      challengeId: challenge.challengeId,
      answer: solve(challenge),
    });
    expect(stale).toMatchObject({ result: 'rejected', code: 'EFFORT_CHALLENGE_NOT_FOUND' });
    const moved = await send(player, 'ANSWER_EFFORT_STEP', {
      challengeId: next.challengeId,
      answer: solve(next),
    });
    expect(moved.hero?.coordinates).toEqual(target);
  });

  it('REQ-DELVE-020 the same commandId replays the answer without a second effect', async () => {
    const player = await newHero();
    const target = (await freeHexes(player))[0];
    const request = await command(player, 'REQUEST_EFFORT_STEP', { target });
    const first = await execute(player, request);
    const again = await execute(player, request);
    expect(again).toMatchObject({ replayed: true, result: 'applied', events: first.events });
    expect((await storedOf(player)).effort!.issued).toBe(1);

    const { challengeId, ...view } = (await progressOf(player)).state.effortChallenge!;
    const wrong = await command(player, 'ANSWER_EFFORT_STEP', {
      challengeId,
      answer: solve({ challengeId, ...view }) + 1,
    });
    const missed = await execute(player, wrong);
    expect(await execute(player, wrong)).toMatchObject({ replayed: true, events: missed.events });
    expect((await storedOf(player)).effort!.issued).toBe(2);

    const open = (await progressOf(player)).state.effortChallenge!;
    const right = await command(player, 'ANSWER_EFFORT_STEP', {
      challengeId: open.challengeId,
      answer: solve(open),
    });
    const moved = await execute(player, right);
    const after = await progressOf(player);
    expect(moved.walk?.steps).toHaveLength(1);
    expect(await execute(player, right)).toMatchObject({
      replayed: true,
      events: moved.events,
      walk: moved.walk,
    });
    expect(await progressOf(player)).toEqual(after);
    expect(heroCellOf(await heldWorld(player))).toEqual(target);
  });

  it('REQ-DELVE-020 a new request replaces the open challenge of the hero', async () => {
    const player = await newHero();
    const { challenge } = await ask(player);
    const { challenge: second } = await ask(player);
    expect(second.challengeId).not.toBe(challenge.challengeId);
    const stale = await send(player, 'ANSWER_EFFORT_STEP', {
      challengeId: challenge.challengeId,
      answer: solve(challenge),
    });
    expect(stale).toMatchObject({ result: 'rejected', code: 'EFFORT_CHALLENGE_NOT_FOUND' });
  });

  it('REQ-DELVE-020 the challenge survives a new server process', async () => {
    const player = await newHero();
    const { challenge, target } = await ask(player);
    world = new WorldService(kit.db, kit.heroes);
    expect((await progressOf(player)).state.effortChallenge).toEqual(challenge);
    const moved = await send(player, 'ANSWER_EFFORT_STEP', {
      challengeId: challenge.challengeId,
      answer: solve(challenge),
    });
    expect(moved.hero?.coordinates).toEqual(target);
  });

  it.each([
    ['Will above 0', 'silesia', 1, 'WILL_NOT_EMPTY'],
    ['the camp', 'camping', 0, 'IN_CAMPING'],
  ])('REQ-DELVE-020 %s refuses the request and stores nothing', async (_name, at, will, code) => {
    const player = await newHero(at, will);
    const before = await storedOf(player);
    const { response } = await ask(player);
    expect(response).toMatchObject({ result: 'rejected', code });
    expect(await storedOf(player)).toEqual(before);
    const journal = await kit.db
      .select()
      .from(commandJournal)
      .where(eq(commandJournal.heroId, player.heroId));
    expect(journal.at(-1)).toMatchObject({ commandType: 'REQUEST_EFFORT_STEP', reason: code });
  });

  it('REQ-DELVE-020 a far hex is refused', async () => {
    const player = await newHero();
    const far = await send(player, 'REQUEST_EFFORT_STEP', {
      target: { columnIndex: 0, rowIndex: 0 },
    });
    expect(far).toMatchObject({ result: 'rejected', code: 'INVALID_STEP' });
  });

  it('REQ-MOVE-23 journals a WORLD_MOVE_TO step refused for insufficient Will', async () => {
    const player = await newHero();
    const { first, target } = await revealRoute(player);
    const sent = await command(player, 'WORLD_MOVE_TO', { target });

    const step = await execute(player, sent);
    const replay = await execute(player, sent);

    expect(step).toMatchObject({
      result: 'rejected',
      code: 'INSUFFICIENT_WILL',
      at: first,
      walk: { stopReason: 'STEP_REFUSED', code: 'INSUFFICIENT_WILL', steps: [], at: first },
    });
    expect(replay).toMatchObject({ replayed: true, at: first, walk: step.walk });
    const [row] = await kit.db
      .select()
      .from(commandJournal)
      .where(eq(commandJournal.commandId, sent.commandId));
    expect(row.events).toContainEqual({
      type: 'WORLD_MOVEMENT_RECEIPT',
      payload: { walk: step.walk, hero: step.hero, revealed: [] },
    });
  });

  it('REQ-MOVE-30 reports the next route cell after Will runs out', async () => {
    const player = await newHero('silesia', 1);
    const { first, second, target } = await revealRoute(player);

    const result = await send(player, 'WORLD_MOVE_TO', { target });

    expect(result).toMatchObject({
      result: 'applied',
      walk: {
        stopReason: 'STEP_REFUSED',
        code: 'INSUFFICIENT_WILL',
        steps: [{ coordinates: first }],
        at: second,
      },
    });
  });

  it('REQ-MOVE-31 rejects a first-step response without its top-level cell', async () => {
    const player = await newHero();
    const { target } = await revealRoute(player);
    const step = await send(player, 'WORLD_MOVE_TO', { target });

    expect(step.result).toBe('rejected');
    expect(worldResponseSchema.safeParse(step).success).toBe(true);
    if (!('at' in step)) throw new Error('Missing refused step coordinates');
    const { at, ...withoutCell } = step;
    expect(at).toBeDefined();
    expect(worldResponseSchema.safeParse(withoutCell).success).toBe(false);
  });

  it('REQ-DELVE-020 the client cannot send an answer with extra fields or without a map', async () => {
    const player = await newHero();
    const { challenge } = await ask(player);
    const sent = await command(player, 'ANSWER_EFFORT_STEP', {
      challengeId: challenge.challengeId,
      answer: 1,
      target: { columnIndex: 1, rowIndex: 1 },
    });
    await expect(world.execute(player.userId, sent)).rejects.toThrow();
    const mapless = await command(player, 'REQUEST_EFFORT_STEP', { target: challenge.target });
    delete (mapless.command.payload as { expectedMapId?: string }).expectedMapId;
    await expect(world.execute(player.userId, mapless)).rejects.toThrow();
  });
});
