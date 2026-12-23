import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { testItemToken } from '@hexoflat/engine/tokens/item-token-test-setup';
import { CAMP_BOOK_HEX } from '@hexoflat/engine/knowledge/camp-book';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { createTestKit, envelope, type TestKit } from '../player/player-test-kit';

describe.skipIf(!inject('dbAvailable'))('A05 Wisdom persistence (real Postgres)', () => {
  let kit: TestKit;
  beforeAll(() => {
    kit = createTestKit();
  });
  afterAll(async () => kit.close());

  async function progress(userId: string, heroId: string) {
    const current = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return { ...current, state: current.state as ProgressState };
  }

  async function command(
    userId: string,
    heroId: string,
    type: string,
    payload: Record<string, unknown>,
  ) {
    const current = await progress(userId, heroId);
    const sent = envelope(
      heroId,
      type,
      { revision: current.state.knowledge.revision, ...payload },
      current.revision,
      { aggregate: 'progress' },
    );
    if (type === 'ARRIVE') delete (sent.command.payload as { revision?: number }).revision;
    return kit.service.execute(userId, sent);
  }

  async function player() {
    const { userId, heroId } = await kit.newPlayer();
    const current = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!;
    const inventory = structuredClone(current.state) as InventoryState;
    inventory.equip.shield = {
      id: `${heroId}:wisdom`,
      key: 'shield',
      type: EHexobjectGroup.EQUIPMENT,
      amount: 1,
      token: {
        ...testItemToken(heroId, 'wisdom', 'shield')!,
        attributes: [{ key: 'wisdom', value: 4 }],
      },
    };
    expect(
      (
        await kit.service.execute(
          userId,
          envelope(heroId, 'DEV_SET_INVENTORY', { inventory }, current.revision),
        )
      ).result,
    ).toBe('applied');
    const saved = await progress(userId, heroId);
    expect(
      (
        await command(userId, heroId, 'DEV_SET_KNOWLEDGE', {
          knowledge: { ...saved.state.knowledge, current: 10 },
        })
      ).result,
    ).toBe('applied');
    return { userId, heroId };
  }

  it('adds Wisdom to a correct Hall answer and saves the total across snapshots', async () => {
    const { userId, heroId } = await player();
    expect(
      (
        await command(userId, heroId, 'ARRIVE', {
          locationKey: 'camping',
          mapId: 'camp',
          coordinates: getHexNeighbors(CAMP_BOOK_HEX)[0],
        })
      ).result,
    ).toBe('applied');
    expect(
      (
        await command(userId, heroId, 'KNOWLEDGE', {
          action: { kind: 'start', mode: 'hall', seed: 'wisdom' },
        })
      ).result,
    ).toBe('applied');
    const current = await progress(userId, heroId);
    const session = current.state.knowledge.session!;
    const sent = envelope(
      heroId,
      'KNOWLEDGE',
      {
        revision: current.state.knowledge.revision,
        action: {
          kind: 'answer',
          sessionId: session.id,
          questionId: session.question.id,
          answer: session.question.answer,
          elapsedMs: 500,
        },
      },
      current.revision,
      { aggregate: 'progress' },
    );
    expect((await kit.service.execute(userId, sent)).result).toBe('applied');
    expect((await kit.service.execute(userId, sent)).replayed).toBe(true);
    expect((await progress(userId, heroId)).state.knowledge).toMatchObject({
      current: 16,
      session: { lastAward: 6, earned: 6 },
    });
  });
});
