import { randomUUID } from 'node:crypto';
import { describe, expect, inject, it } from 'vitest';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import type { SurfaceLocationKey } from '@hexoflat/engine/registry/location-key';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { savedBoardOf } from '@hexoflat/engine/world/saved-board-test-setup';
import { tokensOnBoard } from '@hexoflat/engine/world/token-commands';
import { harvestPlay, type Player } from './harvest-play-kit';
import { readWorldIndex } from './world-index';
import {
  blockAround,
  blockWholeBoard,
  journalOf,
  readStoredWorld,
  servedHeroCell,
  storedGameplay,
} from './world-test-support';

const CAVE = '10:3';
const BESIDE_CAVE = '11:3';
const CAMP_GATE = '9:5';
const BESIDE_CAMP_GATE = '9:6';
const SILESIA_GATE = '7:4';
const EAST_CONNECTOR = '17:8';
const BESIDE_EAST_CONNECTOR = '16:8';

describe.skipIf(!inject('dbAvailable'))('the one way through a gate (real Postgres)', () => {
  const play = harvestPlay();
  const { kit, world, stateOf, willOf, act } = play;

  async function heroAt(cell: string, seen: string): Promise<Player> {
    const player = await play.heroBeside(cell, ({ map }) =>
      exploreCells(map, parseCoordinateKey(seen)),
    );
    await play.emptyHands(player);
    return player;
  }

  const enter = (player: Player, cell: string, more: { commandId?: string } = {}) =>
    act(player, { targetId: `${player.boardId}:${cell}`, action: 'ENTER', ...more });

  async function send(player: Player, type: string, payload: object) {
    const { revision, state } = (await stateOf(player)).progress!;
    const { mapId } = (state as { presence: { mapId: string } }).presence;
    return world().execute(player.userId, {
      commandId: randomUUID(),
      heroId: player.heroId,
      aggregate: 'progress',
      expectedRevision: revision,
      command: { type, payload: { heroId: player.heroId, expectedMapId: mapId, ...payload } },
    });
  }

  const travel = (player: Player, via: object) => send(player, 'WORLD_TRAVEL', { via });

  async function surfaceIdOf({ userId, heroId, expeditionId }: Player, key: SurfaceLocationKey) {
    await world().ensure(userId, heroId, key);
    return (await readWorldIndex(kit().db, expeditionId)).surface[key]!;
  }

  const blockGate = async (player: Player, key: SurfaceLocationKey, cell: string) =>
    blockAround(
      kit().db,
      player.expeditionId,
      await surfaceIdOf(player, key),
      parseCoordinateKey(cell),
    );

  async function fillEastBoard(player: Player): Promise<string> {
    const mapId = await surfaceIdOf(player, 'silesia-east');
    await blockWholeBoard(kit().db, player.expeditionId, mapId);
    return mapId;
  }

  const heroCellAfterReload = async (player: Player) =>
    servedHeroCell({ tokens: await play.served(player) });

  const stored = (player: Player) => storedGameplay(kit().db, player);

  async function insideCave(): Promise<{ player: Player; exitId: string }> {
    const player = await heroAt(BESIDE_CAVE, CAVE);
    const entered = await enter(player, CAVE);
    expect(entered).toMatchObject({ result: 'applied' });
    const { map } = await readStoredWorld(kit().db, player.expeditionId, entered.hero!.mapId);
    const exit = tokensOnBoard(map).find(({ hexobjectKey }) => hexobjectKey === 'cave-exit')!;
    return { player, exitId: exit.id };
  }

  describe('REQ-PM-023 no free arrival cell', () => {
    it('REQ-PM-023 a gate with a blocked way out changes no stored document', async () => {
      const player = await heroAt(BESIDE_CAMP_GATE, CAMP_GATE);
      await blockGate(player, 'camping', SILESIA_GATE);
      const before = await stored(player);

      const refused = await enter(player, CAMP_GATE);

      expect(refused).toMatchObject({ result: 'rejected', code: 'NO_ARRIVAL' });
      expect(await stored(player)).toEqual(before);
    });

    it('REQ-PM-023 a cave exit with a blocked entrance changes no stored document', async () => {
      const { player, exitId } = await insideCave();
      await blockGate(player, 'silesia', CAVE);
      const before = await stored(player);

      const refused = await act(player, { targetId: exitId, action: 'ENTER' });

      expect(refused).toMatchObject({ result: 'rejected', code: 'NO_ARRIVAL' });
      expect(await stored(player)).toEqual(before);
    });

    it('REQ-PM-023 a connector to a full board changes no stored document', async () => {
      const player = await heroAt(EAST_CONNECTOR, EAST_CONNECTOR);
      await fillEastBoard(player);
      const before = await stored(player);

      const refused = await travel(player, { kind: 'exit' });

      expect(refused).toMatchObject({ result: 'rejected', code: 'NO_ARRIVAL' });
      expect(await stored(player)).toEqual(before);
    });
  });

  describe('REQ-PM-021 REQ-PM-023 a walk through a connector to a full board', () => {
    async function walkToFullBoard(from: string) {
      const player = await heroAt(from, EAST_CONNECTOR);
      const eastId = await fillEastBoard(player);
      const eastOf = async () => {
        const east = await readStoredWorld(kit().db, player.expeditionId, eastId);
        return { ...savedBoardOf(east), returnHex: east.returnHex };
      };
      const before = { state: await stateOf(player), east: await eastOf() };
      const walked = await send(player, 'WORLD_MOVE_TO', {
        target: parseCoordinateKey(EAST_CONNECTOR),
      });
      const after = { state: await stateOf(player), east: await eastOf() };
      return { player, before, walked, after };
    }

    const progressIn = ({ state }: { state: Awaited<ReturnType<typeof stateOf>> }) =>
      state.progress!.state as ProgressState;
    const presence = (mapId: string) => ({
      locationKey: 'silesia',
      mapId,
      coordinates: parseCoordinateKey(EAST_CONNECTOR),
    });

    it('REQ-PM-021 REQ-PM-023 the completed step stays and only the crossing is refused', async () => {
      const { player, before, walked, after } = await walkToFullBoard(BESIDE_EAST_CONNECTOR);

      expect(walked).toMatchObject({
        result: 'applied',
        hero: presence(player.boardId),
        walk: {
          steps: [{ coordinates: parseCoordinateKey(EAST_CONNECTOR) }],
          stopReason: 'TRAVEL_REFUSED',
          code: 'NO_ARRIVAL',
        },
      });
      expect(walked.travel).toBeUndefined();
      expect(walked.events.map(({ type }) => type)).not.toContain('WORLD_TRAVELLED');
      const [was, is] = [progressIn(before), progressIn(after)];
      expect(is.presence).toEqual(presence(player.boardId));
      expect(is.steps).toBe(was.steps + 1);
      expect(is.knowledge.current).toBe(was.knowledge.current - 1);
      expect(is.trips).toBe(was.trips);
      expect(is.quests).toEqual(was.quests);
      expect(after.state.inventory).toEqual(before.state.inventory);
      expect(after.east).toEqual(before.east);
      expect(await heroCellAfterReload(player)).toEqual(parseCoordinateKey(EAST_CONNECTOR));
    });

    it('REQ-PM-021 REQ-PM-023 a hero on the connector stays there and pays nothing', async () => {
      const { player, before, walked, after } = await walkToFullBoard(EAST_CONNECTOR);

      expect(walked).toMatchObject({
        result: 'applied',
        hero: presence(player.boardId),
        walk: { steps: [], stopReason: 'TRAVEL_REFUSED', code: 'NO_ARRIVAL' },
      });
      expect(walked.travel).toBeUndefined();
      const [was, is] = [progressIn(before), progressIn(after)];
      expect(is.presence).toEqual(presence(player.boardId));
      expect(is.steps).toBe(was.steps);
      expect(is.knowledge.current).toBe(was.knowledge.current);
      expect(after.state.inventory).toEqual(before.state.inventory);
      expect(after.east).toEqual(before.east);
      expect(await heroCellAfterReload(player)).toEqual(parseCoordinateKey(EAST_CONNECTOR));
    });
  });

  it('REQ-PM-027 a board connector gives the same arrival and events', async () => {
    const player = await heroAt(EAST_CONNECTOR, EAST_CONNECTOR);

    const crossed = await travel(player, { kind: 'exit' });

    expect(crossed).toMatchObject({
      result: 'applied',
      hero: { locationKey: 'silesia-east', coordinates: parseCoordinateKey('1:8') },
      travel: { locationKey: 'silesia-east' },
      events: [
        { type: 'GAME_DAY_STARTED', payload: { reason: 'first-action' } },
        {
          type: 'WORLD_TRAVELLED',
          payload: { from: 'silesia', to: 'silesia-east', via: 'exit' },
        },
        { type: 'FOG_REVEALED', payload: { reason: 'arrival' } },
      ],
    });
  });

  it('REQ-PM-028 a gate payload of WORLD_TRAVEL is invalid and is not a connector', async () => {
    const player = await heroAt(EAST_CONNECTOR, EAST_CONNECTOR);
    const before = await stored(player);

    const sent = travel(player, { kind: 'gate', coordinates: parseCoordinateKey(EAST_CONNECTOR) });

    await expect(sent).rejects.toMatchObject({ code: 'INVALID_COMMAND' });
    expect(await stored(player)).toEqual(before);
    expect(await journalOf(kit().db, player)).toEqual([]);
  });

  it('REQ-PM-029 a repeated ENTER returns the saved answer and has no second effect', async () => {
    const player = await heroAt(BESIDE_CAVE, CAVE);
    const will = await willOf(player);
    const command = { commandId: randomUUID() };
    const first = await enter(player, CAVE, command);
    const after = await stored(player);

    const again = await enter(player, CAVE, command);

    expect(first).toMatchObject({ result: 'applied', travel: { locationKey: 'cave' } });
    expect(again).toMatchObject({
      result: 'applied',
      replayed: true,
      events: first.events,
      hero: first.hero,
      travel: { locationKey: 'cave' },
    });
    expect(await stored(player)).toEqual(after);
    expect(await willOf(player)).toBe(will - 2);
  });
});
