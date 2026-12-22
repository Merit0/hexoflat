import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { campObjectSpots } from '@hexoflat/engine/content/boards/camp-object-spot';
import { randomUUID } from 'node:crypto';
import { arriveAtQuestEntrance } from '../test-support/quest-entrance';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { parseQuestRunDoc, type ProgressState } from '@hexoflat/engine';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { containerStateSchema } from '@hexoflat/engine/containers/container';
import { LOOT_TABLES } from '@hexoflat/engine/content/loot-tables.content';
import { ALL_QUESTS } from '@hexoflat/engine/quests/all-quests';
import type { QuestDefinition } from '@hexoflat/engine/quests/quest-definition';
import { lootStreamLabel } from '@hexoflat/engine/loot/roll-loot';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { heroAggregates } from '../db/schema';
import {
  ensureExpedition,
  expeditionSeed,
  readServerDocument,
} from '../expedition/expedition-store';
import { QuestRunService } from '../quests/quest-run.service';
import { WorldService } from '../world/world.service';
import { createTestKit, envelope, type TestKit } from './player-test-kit';
import { savedTokens } from '@hexoflat/engine/quests/seeker-test-setup';

const dbAvailable = inject('dbAvailable');
const [BOARD] = campObjectSpots(HEXOBJECT_KEYS.QUEST_BOARD);
const NEAR = getHexNeighbors(BOARD)[0];

const SECRET_KEYS = [
  'guaranteed',
  'rolls',
  'entries',
  'chestLootTableId',
  'lootTableId',
  'drop',
  'discarded',
  'tables',
  'contents',
  'sourceId',
  'rngSeed',
  'uniqueDrops',
  'alienRoll',
  'uniqueDropOverride',
  'chanceBp',
];

const SECRET_TEXTS = ['"status":"full"', `"${lootStreamLabel('', '').split(':')[0]}:`];

function secretKeysIn(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => secretKeysIn(item, found));
  else if (value && typeof value === 'object')
    for (const [key, inner] of Object.entries(value)) {
      if (SECRET_KEYS.includes(key)) found.add(key);
      secretKeysIn(inner, found);
    }
  return found;
}

const HEX_WINDOW = 16;

function hexWindows(seed: string): string[] {
  const runs = seed.toLowerCase().match(/[0-9a-f]{16,}/g) ?? [];
  return runs.flatMap((run) =>
    Array.from({ length: run.length - HEX_WINDOW + 1 }, (_, i) => run.slice(i, i + HEX_WINDOW)),
  );
}

function separatorPattern(seed: string): RegExp | null {
  const parts = seed.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  if (parts.join('').length < 8) return null;
  return new RegExp(parts.join('[^a-zA-Z0-9]{0,3}'), 'i');
}

function seedLeak(text: string, seed: string): string | null {
  if (text.includes(seed)) return 'raw';
  if (separatorPattern(seed)?.test(text)) return 'with separators';
  const lower = text.toLowerCase();
  const window = hexWindows(seed).find((part) => lower.includes(part));
  return window ? `as hex ${window}` : null;
}

function expectNoSeeds(label: string, payload: unknown, seeds: string[]) {
  const text = JSON.stringify(payload);
  seeds.forEach((seed, index) =>
    expect(seedLeak(text, seed), `${label} leaks seed #${index}`).toBeNull(),
  );
}

function expectNoSecrets(label: string, payload: unknown, secrets: string[], seeds: string[] = []) {
  const text = JSON.stringify(payload);
  expectNoSeeds(label, payload, seeds);
  expect([...secretKeysIn(payload)], `${label} has a secret key`).toEqual([]);
  for (const marker of SECRET_TEXTS) expect(text, `${label} has ${marker}`).not.toContain(marker);
  for (const id of Object.keys(LOOT_TABLES))
    expect(text, `${label} names table ${id}`).not.toContain(id);
  for (const secret of secrets) expect(text, `${label} leaks a secret`).not.toContain(secret);
}

describe.skipIf(!dbAvailable)(
  'CH-P0 no container answer or projection leaks seeds, tables or drops (real Postgres)',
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
      delete process.env.HEXOFLAT_E2E_FIXTURES;
      await kit.close();
    });

    const progressOf = async (userId: string, heroId: string) =>
      (await kit.service.snapshot(userId, heroId)).aggregates.progress!;

    async function serverSeeds(userId: string, heroId: string): Promise<string[]> {
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      const [row] = await kit.db
        .select()
        .from(heroAggregates)
        .where(and(eq(heroAggregates.heroId, heroId), eq(heroAggregates.kind, 'progress')));
      const rngSeed = (row.serverState as { rngSeed?: string }).rngSeed;
      expect(rngSeed).toBeTruthy();
      return [await expeditionSeed(kit.db, expeditionId), rngSeed!];
    }

    async function boardHero() {
      const { userId, heroId } = await kit.newPlayer();
      const { revision } = await progressOf(userId, heroId);
      const arrive = envelope(
        heroId,
        'ARRIVE',
        { locationKey: 'camping', mapId: randomUUID(), coordinates: NEAR },
        revision,
        { aggregate: 'progress' },
      );
      delete (arrive.command.payload as { revision?: number }).revision;
      expect((await kit.service.execute(userId, arrive)).result).toBe('applied');
      return { userId, heroId };
    }

    async function questHero() {
      const { userId, heroId } = await boardHero();
      const inventory = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!;
      const accept = envelope(heroId, 'QUEST_ACCEPT', { questId: 'seeker-1' }, inventory.revision);
      expect((await kit.service.execute(userId, accept)).result).toBe('applied');
      await arriveAtQuestEntrance(kit, world, userId, heroId);
      return { userId, heroId };
    }

    async function sendQuest(
      userId: string,
      heroId: string,
      type: string,
      payload: Record<string, unknown> = {},
    ) {
      const { revision } = await progressOf(userId, heroId);
      const command = envelope(heroId, type, payload, revision, { aggregate: 'progress' });
      delete (command.command.payload as { revision?: number }).revision;
      return quests.execute(userId, command);
    }

    it.skip('quest chest: quest:result of every command, GET /player/quest and the hero snapshot carry no seed, table or stored drop', async () => {
      const { userId, heroId } = await questHero();
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      const answers: unknown[] = [
        await sendQuest(userId, heroId, 'QUEST_ENTER', { questId: 'seeker-1' }),
      ];
      const docOf = async () =>
        parseQuestRunDoc((await readServerDocument(kit.db, expeditionId, 'srv-quest'))!);
      const { run } = await docOf();
      const secrets = [run.seed];
      const seeds = [run.seed, ...(await serverSeeds(userId, heroId))];
      for (const hex of run.trail)
        answers.push(await sendQuest(userId, heroId, 'QUEST_STEP', { hex }));
      const { board, run: solved } = await docOf();
      const chest = savedTokens({ board }).find(({ key }) => key === HEXOBJECT_KEYS.CHEST);
      const { contents } = containerStateSchema.parse(
        (chest?.state as { container?: unknown } | undefined)?.container,
      );
      const [stored] = contents!;
      expect(stored.length).toBeGreaterThan(0);
      secrets.push(JSON.stringify(stored));
      expect(contents).toHaveLength(1);
      expect(solved.chest).not.toHaveProperty('container');
      answers.push(await quests.snapshot(userId, heroId));
      answers.push(await kit.service.snapshot(userId, heroId));
      const opened = await sendQuest(userId, heroId, 'QUEST_OPEN_CHEST');
      expect(opened.result).toBe('applied');
      answers.push(opened);
      const ground = (opened.quest as { collect: { ground: { hex: unknown }[] } }).collect.ground;
      if (ground[0])
        answers.push(await sendQuest(userId, heroId, 'QUEST_PICKUP', { hex: ground[0].hex }));
      const active = await quests.snapshot(userId, heroId);
      answers.push(active);
      answers.push(await kit.service.snapshot(userId, heroId));
      answers.forEach((answer, index) =>
        expectNoSecrets(`quest answer #${index}`, answer, secrets, seeds),
      );
      expect(((await progressOf(userId, heroId)).state as ProgressState).presence).toEqual({
        locationKey: board.locationKey,
        mapId: board.mapId,
        coordinates: active.quest?.position,
      });
    });

    it('DA5b-4 the same QUEST_CLAIM commandId sent twice leaves one unique instance', async () => {
      process.env.HEXOFLAT_E2E_FIXTURES = '1';
      const catalogue = ALL_QUESTS as Record<string, QuestDefinition>;
      const questId = 'bone-hunter';
      const authored = catalogue[questId];
      catalogue[questId] = {
        ...authored,
        rewards: [{ kind: 'item', itemKey: HEXOBJECT_KEYS.SWORD, amount: 1 }],
        rewardDropContext: { mapTier: 1, tier: 'unique', templateKey: 'lantern-eater' },
      };
      try {
        const { userId, heroId } = await boardHero();
        await kit.service.questFixture(userId, heroId, {
          active: [{ questId, progress: 1, state: 'ready' }],
        });
        const { revision } = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!;
        const claim = envelope(heroId, 'QUEST_CLAIM', { questId }, revision);
        const first = await kit.service.execute(userId, claim);
        const again = await kit.service.execute(userId, claim);
        expect(first.result).toBe('applied');
        expect(again).toMatchObject({ result: 'applied', replayed: true, events: first.events });
        const inventory = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!
          .state as InventoryState;
        const uniques = inventory.bag.filter((cell) => cell?.token?.tier === 'unique');
        expect(uniques.map((cell) => cell!.token!.uniqueKey)).toEqual(['lantern-eater']);
        expectNoSecrets('claim answer', first, [], await serverSeeds(userId, heroId));
      } finally {
        catalogue[questId] = authored;
      }
    });

    it('LG5f camp chest and quest reward: the claim answers and the hero snapshot carry no server seed', async () => {
      process.env.HEXOFLAT_E2E_FIXTURES = '1';
      const { userId, heroId } = await boardHero();
      const seeds = await serverSeeds(userId, heroId);
      const inventory = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!;
      const chest = await kit.service.execute(
        userId,
        envelope(heroId, 'CLAIM_CAMP_CHEST', {}, inventory.revision),
      );
      expect(chest.result).toBe('applied');
      await kit.service.questFixture(userId, heroId, {
        active: [{ questId: 'woodcutter', progress: 10, state: 'ready' }],
      });
      const { revision } = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!;
      const claimed = await kit.service.execute(
        userId,
        envelope(heroId, 'QUEST_CLAIM', { questId: 'woodcutter' }, revision),
      );
      expect(claimed.result).toBe('applied');
      expectNoSeeds('camp chest answer', chest, seeds);
      expectNoSeeds('quest claim answer', claimed, seeds);
      expectNoSeeds('hero snapshot', await kit.service.snapshot(userId, heroId), seeds);
    });
  },
);

describe('LG5f the seed detector', () => {
  const seed = '0123456789abcdef0123456789abcdef:quest:5f0e';

  it('finds a seed raw, with other separators and as a 16-hex substring', () => {
    expect(seedLeak(`x${seed}x`, seed)).toBe('raw');
    expect(seedLeak('quest:0123456789abcdef0123456789abcdef-quest-5f0e.3-4:0', seed)).toBe(
      'with separators',
    );
    expect(seedLeak('id 89abcdef01234567 end', seed)).toBe('as hex 89abcdef01234567');
  });

  it('passes text without the seed', () => {
    expect(seedLeak('quest:4be1c2d3a4f5.3-4:0', seed)).toBeNull();
  });
});

describe('CH-P7 the secrets guard fails when a stored container reaches a response', () => {
  const stored = {
    id: '3,4',
    kind: 'quest-chest',
    at: { columnIndex: 11, rowIndex: 10 },
    contents: [[{ itemKey: 'sword', amount: 1 }]],
    status: 'full',
  };
  const reordered = {
    status: 'full',
    contents: stored.contents,
    at: stored.at,
    kind: stored.kind,
    id: stored.id,
  };

  it('clean public data passes', () => {
    expect(() =>
      expectNoSecrets(
        'clean',
        { quest: { chest: { hex: { columnIndex: 11, rowIndex: 10 }, empty: false } } },
        [],
      ),
    ).not.toThrow();
  });

  it.each([
    ['in the stored key order', stored],
    ['in another key order', reordered],
  ])('a container injected %s is caught', (_name, container) => {
    expect(() =>
      expectNoSecrets(
        'answer',
        { quest: { chest: { hex: { columnIndex: 11, rowIndex: 10 }, container } } },
        [],
      ),
    ).toThrow();
  });

  it('a bare stream label, a table id and a seed are caught', () => {
    expect(() => expectNoSecrets('label', { x: lootStreamLabel('seed-a', '3,4') }, [])).toThrow();
    expect(() => expectNoSecrets('table', { x: Object.keys(LOOT_TABLES)[0] }, [])).toThrow();
    expect(() => expectNoSecrets('seed', { x: 'seed-abc' }, ['seed-abc'])).toThrow();
  });
});
