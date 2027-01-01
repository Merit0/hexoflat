import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, inject, it, vi } from 'vitest';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { mintItem } from '@hexoflat/engine/inventory/inventory-state';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { readServerDocument } from '../expedition/expedition-store';
import { loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
import { harvestPlay, type Act, type Player } from './harvest-play-kit';
import { onHeldMap } from './world-test-support';
import { WorldService } from './world.service';

const GATE = '9:5';
const BESIDE_GATE = '9:6';
const PAIR = 'hero-portal-endpoint';
const PAIR_LIFETIME_MS = 5 * 60 * 1000;

describe.skipIf(!inject('dbAvailable'))('a drawn gate waits for its cell (real Postgres)', () => {
  const play = harvestPlay();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function reloaded({ userId, heroId }: Player) {
    const fresh = new WorldService(play.kit().db, play.kit().heroes);
    return (await fresh.snapshot(userId, heroId)) as ClientWorldSnapshot;
  }

  const kindsAt = ({ tokens }: ClientWorldSnapshot, cell: string) =>
    play.at(tokens, cell).map(({ kind }) => kind);
  const idOf = ({ tokens }: ClientWorldSnapshot, kind: string) =>
    tokens.find((token) => token.kind === kind)!.id;

  async function send(player: Player, service: 'world' | 'player', type: string, sent: object) {
    const { userId, heroId } = player;
    const { revision, state } = (await play.stateOf(player)).progress!;
    const payload = { heroId, ...onHeldMap(type, { ...sent }, state) };
    const receiver = { world: play.world(), player: play.kit().service }[service];
    const answer = await receiver.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: revision,
      command: { type, payload },
    });
    expect(answer).toMatchObject({ result: 'applied' });
    return reloaded(player);
  }

  async function act(player: Player, sent: Act) {
    expect(await play.act(player, sent)).toMatchObject({ result: 'applied' });
    return reloaded(player);
  }

  async function holdScroll({ heroId }: Player): Promise<string> {
    return play.kit().db.transaction(async (tx) => {
      const { inventory } = await loadAggregatesForUpdate(tx, heroId, ['inventory']);
      const state: InventoryState = structuredClone(inventory!.state);
      const scroll = mintItem(state, 'hero-portal', 1);
      state.equip.weapon = scroll;
      await saveAggregate(tx, heroId, 'inventory', inventory!.revision, state);
      return scroll.id;
    });
  }

  async function changesAtGate({ expeditionId, boardId }: Player) {
    const raw = await readServerDocument(play.kit().db, expeditionId, 'srv-drawn-tokens');
    const { boards } = JSON.parse(raw!) as {
      boards: Record<string, { change: string; id: string; hexobjectKey: string }[]>;
    };
    return boards[boardId]
      .filter(({ id }) => id === `${boardId}:${GATE}`)
      .map(({ change, hexobjectKey }) => `${change} ${hexobjectKey}`);
  }

  async function heroWithPairOnGateCell(): Promise<Player> {
    const player = await play.heroBeside(BESIDE_GATE, ({ map }) =>
      exploreCells(map, parseCoordinateKey(GATE)),
    );
    await play.tripToCamp(player);
    await send(player, 'player', 'SWITCH_TELEPORT', { teleport: true });
    await send(player, 'player', 'SWITCH_PORTALS', { portals: 'OFF' });
    const targetId = `${player.boardId}:${GATE}`;
    await act(player, { targetId, action: 'CUT', toolId: player.axe });
    await play.emptyHands(player);
    expect(kindsAt(await act(player, { targetId, action: 'TAKE' }), GATE)).toEqual([]);
    const toolId = await holdScroll(player);
    const opened = await send(player, 'world', 'WORLD_INTERACT', {
      action: 'USE',
      toolId,
      at: parseCoordinateKey(GATE),
    });
    expect(kindsAt(opened, GATE)).toEqual([PAIR]);
    await play.emptyHands(player);
    return player;
  }

  it('REQ-PM-037 the gate waits under the pair and returns when the pair closes', async () => {
    const player = await heroWithPairOnGateCell();

    const on = await send(player, 'player', 'SWITCH_PORTALS', { portals: 'ON' });
    expect(kindsAt(on, GATE)).toEqual([PAIR]);
    const camp = await act(player, { targetId: idOf(on, PAIR), action: 'ENTER' });
    expect(camp.locationKey).toBe('camping');
    expect(await changesAtGate(player)).toEqual(['DEFERRED camping-entrance', 'REMOVED tree']);

    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + PAIR_LIFETIME_MS);
    const closed = await send(player, 'world', 'WORLD_EXPIRE_PORTAL', { originId: idOf(on, PAIR) });
    expect(closed.tokens.map(({ kind }) => kind)).not.toContain(PAIR);
    expect(await changesAtGate(player)).toEqual(['REMOVED tree']);

    await send(player, 'world', 'WORLD_MOVE_TO', { target: parseCoordinateKey('7:5') });
    const home = await act(player, { targetId: idOf(closed, 'homeland-gate'), action: 'ENTER' });
    expect(home.locationKey).toBe('silesia');
    expect(kindsAt(home, GATE)).toEqual(['camping-entrance']);
  });
});
