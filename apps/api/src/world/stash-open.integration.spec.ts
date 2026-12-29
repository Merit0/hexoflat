import { randomUUID } from 'node:crypto';
import { describe, expect, inject, it } from 'vitest';
import { campObjectSpots } from '@hexoflat/engine/content/boards/camp-object-spot';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { CAMP_CHEST_ITEMS } from '@hexoflat/engine/inventory/stash-constants';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { drawnTokenId } from '@hexoflat/engine/world/token-ids';
import { envelope } from '../player/player-test-kit';
import { harvestPlay } from './harvest-play-kit';

const [CHEST] = campObjectSpots(HEXOBJECT_KEYS.STASH_CHEST);
const NEAR = coordinateKey(getHexNeighbors(CHEST)[0]);
const FAR = coordinateKey({ columnIndex: CHEST.columnIndex + 2, rowIndex: CHEST.rowIndex });

describe.skipIf(!inject('dbAvailable'))('the hand opens the stash chest (real Postgres)', () => {
  const play = harvestPlay();
  const nothing = () => undefined;

  async function heroInCampAt(spot: string) {
    const player = await play.heroBeside(spot, nothing, 'camping');
    await play.emptyHands(player);
    return { player, targetId: drawnTokenId(player.boardId, CHEST) };
  }

  it('REQ-CAMP-OBJECT-002 opens for free, once per command, and the camp gear follows', async () => {
    const { player, targetId } = await heroInCampAt(NEAR);
    const will = await play.willOf(player);
    const { revision: expectedRevision } = (await play.stateOf(player)).progress!;
    const command = {
      targetId,
      action: 'OPEN',
      commandId: randomUUID(),
      expectedRevision,
    } as const;

    const opened = await play.act(player, command);
    const again = await play.act(player, command);

    expect(opened.result).toBe('applied');
    expect(opened.events).toContainEqual({
      type: 'STASH_OPENED',
      payload: { heroId: player.heroId, tokenId: targetId },
    });
    expect(again).toMatchObject({ result: 'applied', replayed: true });
    expect(await play.willOf(player)).toBe(will);

    const { revision } = (await play.stateOf(player)).inventory!;
    const claimed = await play
      .kit()
      .service.execute(player.userId, envelope(player.heroId, 'CLAIM_CAMP_CHEST', {}, revision));
    const { stash } = claimed.aggregates.inventory!.state as InventoryState;
    expect(stash.chests).toBe(1);
    expect(stash.cells.flatMap((cell) => cell?.key ?? [])).toEqual([...CAMP_CHEST_ITEMS]);
  });

  it('REQ-CAMP-OBJECT-003 refuses a hero far from the chest', async () => {
    const { player, targetId } = await heroInCampAt(FAR);

    expect(await play.act(player, { targetId, action: 'OPEN' })).toMatchObject({
      result: 'rejected',
      code: 'NOT_ADJACENT',
    });
  });
});
