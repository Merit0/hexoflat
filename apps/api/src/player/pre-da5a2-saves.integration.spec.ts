import { readWorldIndex } from '../world/world-index';
import { Logger } from '@nestjs/common';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';
import { type ProgressState } from '@hexoflat/engine';
import { campObjectSpots } from '@hexoflat/engine/content/boards/camp-object-spot';
import { tokenTypeOfDimension } from '@hexoflat/engine/dimensions/dimensions';
import { questDimension, type QuestDefinition } from '@hexoflat/engine/quests/quest-definition';
import type { QuestOfferBoardProjection } from '@hexoflat/engine/quests/quest-board-projection';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { QuestRunService } from '../quests/quest-run.service';
import { arriveAtQuestEntrance } from '../test-support/quest-entrance';
import { WorldService } from '../world/world.service';
import { createTestKit, envelope, type TestKit } from './player-test-kit';

type Player = { userId: string; heroId: string };
type StoredOffer = { definition: QuestDefinition };
const [QUEST_BOARD] = campObjectSpots(HEXOBJECT_KEYS.QUEST_BOARD);
const NEAR_BOARD = getHexNeighbors(QUEST_BOARD)[0];

function oldOffer<T extends StoredOffer>(offer: T) {
  const { rewardDropContext, ...definition } = offer.definition;
  const dimension = questDimension(offer.definition);
  return {
    ...offer,
    definition: {
      ...definition,
      dimension,
      ...(rewardDropContext
        ? {
            rewardDropContext: { tokenType: tokenTypeOfDimension(dimension), ...rewardDropContext },
          }
        : {}),
    },
  };
}

describe.skipIf(!inject('dbAvailable'))(
  'saved Seeker offers written before DA5a-2 (real Postgres)',
  () => {
    let kit: TestKit;
    let world: WorldService;
    let quests: QuestRunService;

    beforeAll(() => {
      kit = createTestKit();
      world = new WorldService(kit.db, kit.heroes);
      quests = new QuestRunService(kit.db, kit.heroes);
    });
    afterAll(async () => {
      await kit.close();
    });

    const warn = vi.spyOn(Logger.prototype, 'warn');
    beforeEach(() => {
      warn.mockReset();
    });
    afterEach(() => {
      expect(warn).not.toHaveBeenCalled();
    });

    const aggregatesOf = async ({ userId, heroId }: Player) =>
      (await kit.service.snapshot(userId, heroId)).aggregates;
    const projectionOf = async (player: Player) =>
      (await aggregatesOf(player)).progress!.state as ProgressState & {
        questBoard: QuestOfferBoardProjection;
      };

    async function playerCommand(player: Player, type: string, payload: object, aggregate: string) {
      const { revision } = (await aggregatesOf(player))[aggregate as 'progress']!;
      const command = envelope(player.heroId, type, { ...payload }, revision, { aggregate });
      if (type === 'ARRIVE') delete (command.command.payload as { revision?: number }).revision;
      const result = await kit.service.execute(player.userId, command);
      expect(result).toMatchObject({ result: 'applied' });
    }

    async function playerWithOffers(): Promise<Player> {
      const player = await kit.newPlayer();
      await world.ensure(player.userId, player.heroId, 'camping');
      const expeditionId = await ensureExpedition(kit.db, player.userId, player.heroId);
      const mapId = (await readWorldIndex(kit.db, expeditionId)).surface.camping!;
      await playerCommand(
        player,
        'ARRIVE',
        { mapId, locationKey: 'camping', coordinates: NEAR_BOARD },
        'progress',
      );
      await playerCommand(player, 'QUEST_BOARD_SYNC', {}, 'progress');
      return player;
    }

    async function storedDocument<T>(player: Player, key: string) {
      const expeditionId = await ensureExpedition(kit.db, player.userId, player.heroId);
      const raw = (await readServerDocument(kit.db, expeditionId, key))!;
      return { expeditionId, value: JSON.parse(raw) as T };
    }

    const writeDocument = (expeditionId: string, key: string, value: unknown) =>
      kit.db.transaction((tx) => writeServerDocument(tx, expeditionId, key, JSON.stringify(value)));

    it.skip('REQ-SAVE-17 rejects an old nested offer in the current srv-quest document', async () => {
      const player = await playerWithOffers();
      const offer = (await projectionOf(player)).questBoard.offers.find(
        (entry) => entry.expedition,
      )!;
      await playerCommand(player, 'QUEST_ACCEPT', { questId: offer.id }, 'inventory');
      await arriveAtQuestEntrance(kit, world, player.userId, player.heroId, true, offer.id);

      const run = async (type: string, payload: object) => {
        const { revision } = (await aggregatesOf(player)).progress!;
        const command = envelope(player.heroId, type, { ...payload }, revision, {
          aggregate: 'progress',
        });
        delete (command.command.payload as { revision?: number }).revision;
        return quests.execute(player.userId, command);
      };
      expect((await run('QUEST_ENTER', { questId: offer.id })).result).toBe('applied');

      type RunDoc = { run: { generatedOffer: StoredOffer; trail: object[] } };
      const { expeditionId, value } = await storedDocument<RunDoc>(player, 'srv-quest');
      const old = {
        ...value,
        run: { ...value.run, generatedOffer: oldOffer(value.run.generatedOffer) },
      };
      expect(old.run.generatedOffer.definition.dimension).toBe('earth');
      await writeDocument(expeditionId, 'srv-quest', old);

      await expect(quests.snapshot(player.userId, player.heroId)).rejects.toMatchObject({
        code: 'SAVE_DOCUMENT_INVALID',
      });
      await expect(run('QUEST_STEP', { hex: value.run.trail[0] })).rejects.toMatchObject({
        code: 'SAVE_DOCUMENT_INVALID',
      });
      const stored = (await storedDocument<RunDoc>(player, 'srv-quest')).value;
      expect(stored).toEqual(old);
    });
  },
);
