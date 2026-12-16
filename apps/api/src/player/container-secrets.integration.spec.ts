import { arriveAtQuestEntrance } from '../test-support/quest-entrance';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { parseQuestRunDoc, type ProgressState } from '@hexoflat/engine';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { isAlive, isFreeHex } from '@hexoflat/engine/battle/battle-board';
import { lootTableIdOfKind } from '@hexoflat/engine/battle/battle-catalogue';
import { battleRngSeed, battlefieldSeed } from '@hexoflat/engine/battle/battlefield';
import { squadFieldSeed } from '@hexoflat/engine/squads/squad-battle';
import { engagedSquads } from '@hexoflat/engine/squads/squad-state';
import type { BattleProjection } from '@hexoflat/engine/battle/projection';
import { hexNeighbours, sameHex } from '@hexoflat/engine/battle/hex-battle-geom';
import { rollContainerContents } from '@hexoflat/engine/containers/create-container';
import { createChestContainers } from '@hexoflat/engine/chests/create-chest-containers';
import { containerStateSchema, type LootLists } from '@hexoflat/engine/containers/container';
import { lootTableOf } from '@hexoflat/engine/content/loot-tables.content';
import { locationDropContext } from '@hexoflat/engine/registry/location-drop-context';
import { campObjectSpots } from '@hexoflat/engine/content/boards/camp-object-spot';
import { LOOT_TABLES, SKELETON_KING_TABLE_ID } from '@hexoflat/engine/content/loot-tables.content';
import { ALL_QUESTS } from '@hexoflat/engine/quests/all-quests';
import type { QuestDefinition } from '@hexoflat/engine/quests/quest-definition';
import { lootStreamLabel } from '@hexoflat/engine/loot/roll-loot';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { getHexNeighbors, coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { worldDropContext } from '@hexoflat/engine/world/server-world';
import { heroAggregates } from '../db/schema';
import {
  ensureExpedition,
  expeditionSeed,
  readServerDocument,
} from '../expedition/expedition-store';
import { QuestRunService } from '../quests/quest-run.service';
import {
  DESCENT,
  EHexActionTypeForTests,
  deserializeWorld,
  readStoredWorld,
  onHeldMap,
  placeHeroIn,
  standBesideObject,
  storeHeroOn,
} from '../world/world-test-support';
import { saveWorldDocument } from '../world/world-documents';
import { WorldService, type WorldResponse } from '../world/world.service';
import { createTestKit, envelope, type TestKit } from './player-test-kit';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken } from '@hexoflat/engine/world/game-boards-test-setup';
import { tokenIdOn, tokenOn } from '@hexoflat/engine/world/token-commands';
import { participantsOf, moveParticipant, positionOf } from '@hexoflat/engine/battle/participants';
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

    async function sendWorld(
      userId: string,
      heroId: string,
      type: string,
      payload: Record<string, unknown>,
    ): Promise<WorldResponse> {
      const progress = await progressOf(userId, heroId);
      return world.execute(userId, {
        commandId: randomUUID(),
        heroId,
        aggregate: 'progress',
        expectedRevision: progress.revision,
        command: { type, payload: { heroId, ...onHeldMap(type, payload, progress.state) } },
      });
    }

    async function heldWorld(userId: string, heroId: string) {
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      const presence = (await progressOf(userId, heroId)).state as { presence: { mapId: string } };
      const docKey = `srv-world:${presence.presence.mapId}`;
      const loaded = await readStoredWorld(kit.db, expeditionId, presence.presence.mapId);
      return { expeditionId, docKey, loaded };
    }

    async function saveWorld(expeditionId: string, loaded: ReturnType<typeof deserializeWorld>) {
      await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, loaded));
    }

    async function enterChestLevel(userId: string, heroId: string) {
      await placeHeroIn(world, userId, heroId, 'cave');
      await sendWorld(userId, heroId, 'WORLD_ENTER', { locationKey: 'cave' });
      const { expeditionId, loaded } = await heldWorld(userId, heroId);
      const coordinates = standBesideObject(loaded, DESCENT);
      await storeHeroOn(kit.db, { heroId, expeditionId }, loaded);
      const down = await sendWorld(userId, heroId, 'WORLD_TRAVEL', {
        via: { kind: 'gate', coordinates },
      });
      expect(down.result).toBe('applied');
      const level = await heldWorld(userId, heroId);
      const chest = await placeChestBeside(level, true);
      return { ...level, chest };
    }

    async function placeChestBeside(
      { expeditionId, loaded }: Awaited<ReturnType<typeof heldWorld>>,
      fill = false,
    ) {
      const spot = getHexNeighbors(loaded.heroCoordinates!).find((hex) => {
        const tile = loaded.map.tiles.find(
          (t) =>
            t.coordinates.columnIndex === hex.columnIndex &&
            t.coordinates.rowIndex === hex.rowIndex,
        );
        return !!tile && tokenIdOn(loaded.map, tile) === null && tile.terrain === 'ground';
      })!;
      const tile = loaded.map.tiles.find(
        (t) =>
          t.coordinates.columnIndex === spot.columnIndex &&
          t.coordinates.rowIndex === spot.rowIndex,
      )!;
      putTestToken(
        loaded.map,
        tile,
        HexObjectFactory.create(fixtureTokenId(HEXOBJECT_KEYS.CHEST, spot), HEXOBJECT_KEYS.CHEST),
      );
      tile.isRevealed = true;
      if (fill)
        createChestContainers(loaded.map, {
          seed: loaded.worldSeed,
          sourceId: loaded.mapId,
          dropContext: worldDropContext(loaded),
        });
      await saveWorld(expeditionId, loaded);
      return tile;
    }

    it.skip('world chest: the OPEN answer, a later tick, the world snapshot and the hero snapshot carry no seed, table or drop', async () => {
      const { userId, heroId } = await kit.newPlayer();
      await placeHeroIn(world, userId, heroId, 'cave');
      await sendWorld(userId, heroId, 'WORLD_ENTER', { locationKey: 'cave' });
      const level = await heldWorld(userId, heroId);
      const { loaded } = level;
      const { coordinates: spot } = await placeChestBeside(level);
      const secrets = [loaded.worldSeed, loaded.mapId].filter((value) => value.length > 6);
      const seeds = [loaded.worldSeed, ...(await serverSeeds(userId, heroId))];

      const opened = await sendWorld(userId, heroId, 'WORLD_ACTION', {
        coordinates: spot,
        actionType: EHexActionTypeForTests.OPEN,
        toolKey: HEXOBJECT_KEYS.HAND,
      });
      expect(opened.result).toBe('applied');
      expect(opened.events.some((event) => event.type === 'CONTAINER_OPENED')).toBe(true);
      expectNoSecrets('OPEN answer', opened, [loaded.worldSeed], seeds);
      const ticked = await sendWorld(userId, heroId, 'WORLD_TICK', {});
      expectNoSecrets('tick answer', ticked, [loaded.worldSeed], seeds);
      expectNoSecrets(
        'world snapshot',
        await world.snapshot(userId, heroId),
        [loaded.worldSeed],
        seeds,
      );
      expectNoSecrets(
        'hero snapshot',
        await kit.service.snapshot(userId, heroId),
        secrets.slice(0, 1),
        seeds,
      );
    });

    it.skip('CH-P6 world: a cave chest holds its contents in the server document only; the snapshot before and after OPEN shows none', async () => {
      const { userId, heroId } = await kit.newPlayer();
      const { expeditionId, docKey, loaded, chest } = await enterChestLevel(userId, heroId);
      const contents = tokenOn(loaded.map, chest)!.container!.contents!;
      expect(contents.length).toBeGreaterThan(0);
      expect(JSON.stringify(await readServerDocument(kit.db, expeditionId, docKey))).toContain(
        'contents',
      );
      const secrets = [loaded.worldSeed, JSON.stringify(contents)];
      expectNoSecrets('snapshot before OPEN', await world.snapshot(userId, heroId), secrets);
      expectNoSecrets(
        'hero snapshot before OPEN',
        await kit.service.snapshot(userId, heroId),
        secrets,
      );
      const opened = await sendWorld(userId, heroId, 'WORLD_ACTION', {
        coordinates: chest.coordinates,
        actionType: EHexActionTypeForTests.OPEN,
        toolKey: HEXOBJECT_KEYS.HAND,
      });
      expect(opened.result).toBe('applied');
      expectNoSecrets('OPEN answer', opened, secrets);
      expectNoSecrets('snapshot after OPEN', await world.snapshot(userId, heroId), secrets);
      expectNoSecrets(
        'hero snapshot after OPEN',
        await kit.service.snapshot(userId, heroId),
        secrets,
      );
    });

    it.skip('F-S1 fixed: a world snapshot no longer names the table id of a full chest', async () => {
      const { userId, heroId } = await kit.newPlayer();
      await enterChestLevel(userId, heroId);
      const text = JSON.stringify(await world.snapshot(userId, heroId));
      expect(text).not.toContain('lootTableId');
      expect(text).not.toContain('cave-chest-loot');
      expect(text).toContain('"chest"');
    });

    async function wonGrave(
      squadKey: string = HEXOBJECT_KEYS.SKELETON_PACK,
      boss: { tableId: string } | null = null,
    ) {
      process.env.HEXOFLAT_E2E_FIXTURES = '1';
      const { userId, heroId } = await kit.newPlayer();
      await kit.service.grantItem(userId, heroId, HEXOBJECT_KEYS.SWORD, 1, 'dev');
      await placeHeroIn(world, userId, heroId, 'cave');
      await sendWorld(userId, heroId, 'WORLD_ENTER', { locationKey: 'cave' });
      const { expeditionId, loaded } = await heldWorld(userId, heroId);
      const spot = getHexNeighbors(loaded.heroCoordinates!).find((hex) => {
        const tile = loaded.map.tiles.find(
          (t) =>
            t.coordinates.columnIndex === hex.columnIndex &&
            t.coordinates.rowIndex === hex.rowIndex,
        );
        return !!tile && tokenIdOn(loaded.map, tile) === null && tile.terrain === 'ground';
      })!;
      const tile = loaded.map.tiles.find(
        (t) =>
          t.coordinates.columnIndex === spot.columnIndex &&
          t.coordinates.rowIndex === spot.rowIndex,
      )!;
      putTestToken(
        loaded.map,
        tile,
        HexObjectFactory.create(fixtureTokenId(squadKey, spot), squadKey as never),
      );
      tile.isRevealed = true;
      await saveWorld(expeditionId, loaded);
      await sendWorld(userId, heroId, 'WORLD_ACTION', {
        coordinates: spot,
        actionType: EHexActionTypeForTests.ATTACK,
        toolKey: HEXOBJECT_KEYS.HAND,
      });
      await sendWorld(userId, heroId, 'WORLD_BATTLE', { kind: 'start' });
      if (boss) await world.battleFixture(userId, heroId, { kind: 'force-unique-drops' });
      await world.battleFixture(userId, heroId, { kind: 'finish', outcome: 'victory' });
      const held = await heldWorld(userId, heroId);
      const battle = held.loaded.battle!;
      expect(battle.tokenSecret).toEqual({
        seed: held.loaded.worldSeed,
        mapId: held.loaded.mapId,
      });
      const roomy = (hex: IHexCoordinates) =>
        hexNeighbours(hex).filter((n) => isFreeHex(battle, n)).length;
      const graves = battle.collect!.graves.filter(
        ({ tables }) => !boss || tables.includes(boss.tableId),
      );
      const grave = graves.sort((a, b) => roomy(b.hex) - roomy(a.hex))[0].hex;
      const hero = participantsOf(battle).find((c) => c.side === 'heroes')!;
      moveParticipant(
        battle,
        hero,
        hexNeighbours(grave).find((hex) => isFreeHex(battle, hex, hero.id))!,
      );
      await saveWorld(held.expeditionId, held.loaded);
      return {
        userId,
        heroId,
        grave,
        seed: battle.seed,
        id: battle.id,
        seeds: [battle.seed, held.loaded.worldSeed, ...(await serverSeeds(userId, heroId))],
      };
    }

    it.skip('grave: the loot answer, the pickup answer, the battle view and the hero snapshot carry no seed, table or drop', async () => {
      const c = await wonGrave();
      const secrets = [c.seed];
      expectNoSecrets(
        'battle view before loot',
        await world.snapshot(c.userId, c.heroId),
        secrets,
        c.seeds,
      );
      expectNoSecrets(
        'hero snapshot before loot',
        await kit.service.snapshot(c.userId, c.heroId),
        secrets,
        c.seeds,
      );
      const looted = await sendWorld(c.userId, c.heroId, 'WORLD_BATTLE', {
        kind: 'hero',
        action: { kind: 'loot-grave', hex: c.grave },
      });
      expect(looted.result).toBe('applied');
      expectNoSecrets('loot answer', looted, secrets, c.seeds);
      const view = (await world.snapshot(c.userId, c.heroId)) as {
        battleView: { collect: { items: { hex: IHexCoordinates }[] } };
      };
      expectNoSecrets('battle view', view, secrets, c.seeds);
      const item = view.battleView.collect.items[0];
      if (item) {
        const picked = await sendWorld(c.userId, c.heroId, 'WORLD_BATTLE', {
          kind: 'hero',
          action: { kind: 'pickup-loot', hex: item.hex },
        });
        expectNoSecrets('pickup answer', picked, secrets, c.seeds);
      }
      expectNoSecrets(
        'hero snapshot',
        await kit.service.snapshot(c.userId, c.heroId),
        secrets,
        c.seeds,
      );
    });

    it.skip('DA5b-5 a boss grave with a forced Alien: no answer or projection carries a chance, a rule or a seed', async () => {
      const c = await wonGrave(HEXOBJECT_KEYS.BONE_COURT, { tableId: SKELETON_KING_TABLE_ID });
      const held = (await heldWorld(c.userId, c.heroId)).loaded.battle!;
      expect(held.uniqueDropOverride).toBeUndefined();
      const stored = held.collect!.graves.find((grave) => sameHex(grave.hex, c.grave))!;
      const uniques = stored.container!.contents!.flat().filter((drop) => drop.token?.uniqueKey);
      expect(uniques.map((drop) => drop.token!.uniqueKey)).toEqual([
        'lantern-eater',
        'last-verdict',
      ]);
      const { instanceId } = uniques[1].token!;
      const before = await world.snapshot(c.userId, c.heroId);
      expectNoSecrets('battle view before loot', before, [c.seed, instanceId!], c.seeds);
      const looted = await sendWorld(c.userId, c.heroId, 'WORLD_BATTLE', {
        kind: 'hero',
        action: { kind: 'loot-grave', hex: c.grave },
      });
      expect(looted.result).toBe('applied');
      expect(JSON.stringify(looted)).toContain(instanceId);
      expectNoSecrets('loot answer', looted, [c.seed], c.seeds);
      const view = (await world.snapshot(c.userId, c.heroId)) as { battleView: BattleProjection };
      expectNoSecrets('battle view after loot', view, [c.seed], c.seeds);
      const item = view.battleView.collect!.items.find(
        ({ token }) => token?.uniqueKey === 'last-verdict',
      );
      expect(item?.token).toMatchObject({ instanceId, tokenType: 'alien' });
      const picked = await sendWorld(c.userId, c.heroId, 'WORLD_BATTLE', {
        kind: 'hero',
        action: { kind: 'pickup-loot', hex: item!.hex },
      });
      expectNoSecrets('pickup answer', picked, [c.seed], c.seeds);
      expectNoSecrets(
        'hero snapshot',
        await kit.service.snapshot(c.userId, c.heroId),
        [c.seed],
        c.seeds,
      );
    });

    it.skip('DA5b-5 the force hook is refused without the fixtures flag and cannot be sent as a command', async () => {
      const c = await wonGrave();
      process.env.HEXOFLAT_E2E_FIXTURES = '';
      await expect(
        world.battleFixture(c.userId, c.heroId, { kind: 'force-unique-drops' }),
      ).rejects.toThrow('FORBIDDEN');
      await expect(
        sendWorld(c.userId, c.heroId, 'WORLD_BATTLE', { kind: 'force-unique-drops' }),
      ).rejects.toThrow('INVALID_COMMAND');
      process.env.HEXOFLAT_E2E_FIXTURES = '1';
    });

    const itemsOf = (lists: LootLists) =>
      lists.map((list) => list.map(({ itemKey, amount }) => ({ itemKey, amount })));

    function predictFromPublicData(view: BattleProjection, fieldSeed: string) {
      return view.collect!.graves.map(({ hex }) => {
        const tables = view.creatures
          .filter((c) => c.side === 'enemies' && !isAlive(c) && sameHex(positionOf(view, c), hex))
          .flatMap((c) => lootTableIdOfKind(c.kind) ?? [])
          .map((id) => lootTableOf(id));
        return itemsOf(
          rollContainerContents({
            kind: 'grave',
            tables,
            seed: fieldSeed,
            sourceId: view.id,
            targetKey: coordinateKey(hex),
            dropContext: locationDropContext('cave'),
          }),
        );
      });
    }

    it.skip('LG5g-1 the client cannot reproduce the grave contents from client-visible battle data', async () => {
      const c = await wonGrave(HEXOBJECT_KEYS.BONE_COURT);
      const snapshot = (await world.snapshot(c.userId, c.heroId)) as {
        battleView: BattleProjection;
      };
      const { battleView } = snapshot;
      const { loaded } = await heldWorld(c.userId, c.heroId);
      const battle = loaded.battle!;
      const groups = engagedSquads(loaded.map, loaded.engagement!)!;
      const fieldSeed = squadFieldSeed(groups);
      expect(battle.seed).toBe(battleRngSeed(loaded.worldSeed, fieldSeed));
      expect(battleView.id).toMatch(/^battle:[0-9a-f]{16}$/);
      expect(battleView.id).not.toContain(loaded.mapId);
      for (const { squad } of groups) expect(battleView.id).not.toContain(squad.id);
      const guessedSeed = battlefieldSeed(battleView.id, 0);
      expect(guessedSeed).not.toBe(fieldSeed);
      expect(guessedSeed).not.toBe(battle.seed);
      expect(battleView).not.toHaveProperty('seed');
      expectNoSeeds('battle snapshot', snapshot, [battle.seed, loaded.worldSeed]);
      const stored = battle.collect!.graves;
      const actual = battleView.collect!.graves.map(({ hex }) =>
        itemsOf(stored.find((grave) => sameHex(grave.hex, hex))!.container!.contents!),
      );
      expect(actual.flat(2).length).toBeGreaterThan(0);
      expect(predictFromPublicData(battleView, guessedSeed)).not.toEqual(actual);
      expect(predictFromPublicData(battleView, fieldSeed)).not.toEqual(actual);
    });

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
