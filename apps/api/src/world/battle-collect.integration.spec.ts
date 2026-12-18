import { battleStepsOf } from './world-test-support';
import { battleOfDocument } from '@hexoflat/engine/battle/battle-document';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  EHexActionTypeForTests,
  deserializeWorld,
  onHeldMap,
  placeHeroIn,
  readStoredWorld,
  serializeWorldDocument,
} from './world-test-support';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { createTestKit, envelope, type TestKit } from '../player/player-test-kit';
import { BATTLE_RULES } from '@hexoflat/engine/battle/battle-content';
import { battleBoardMapId } from '@hexoflat/engine/battle/battle-field';
import {
  LOOT_TABLES,
  SKELETON_WARRIOR_TABLE_ID,
} from '@hexoflat/engine/content/loot-tables.content';
import { lootTableSchema } from '@hexoflat/engine/loot/loot-table';
import { giveTurn } from '@hexoflat/engine/battle/battle-test-setup';
import { isFreeHex } from '@hexoflat/engine/battle/battle-board';
import { hexNeighbours } from '@hexoflat/engine/battle/hex-battle-geom';
import { itemLedger } from '../db/schema';
import { eq } from 'drizzle-orm';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { saveWorldDocument } from './world-documents';
import { WorldService, type WorldResponse } from './world.service';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken } from '@hexoflat/engine/world/game-boards-test-setup';
import { tokenIdOn, tokenOn } from '@hexoflat/engine/world/token-commands';
import {
  participantsOf,
  moveParticipant,
  positionOf,
  setHp,
} from '@hexoflat/engine/battle/participants';

const dbAvailable = inject('dbAvailable');

describe.skipIf(!dbAvailable)('battle close and restore as they are (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  async function send(
    userId: string,
    heroId: string,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<WorldResponse> {
    const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return world.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: progress.revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, progress.state) } },
    });
  }

  async function openBattle(potions = 0, locationKey: 'cave' | 'silesia' = 'cave') {
    const { userId, heroId } = await kit.newPlayer();
    await kit.service.grantItem(userId, heroId, HEXOBJECT_KEYS.SWORD, 1, 'dev');
    if (potions) {
      await kit.service.grantItem(userId, heroId, HEXOBJECT_KEYS.HEALTH_BOTTLE, potions, 'dev');
    }
    await placeHeroIn(world, userId, heroId, locationKey);
    await send(userId, heroId, 'WORLD_ENTER', { locationKey });
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const presence = (
      (await kit.service.snapshot(userId, heroId)).aggregates.progress!.state as {
        presence: { mapId: string };
      }
    ).presence;
    const docKey = `srv-world:${presence.mapId}`;
    const loaded = deserializeWorld(
      JSON.parse((await readServerDocument(kit.db, expeditionId, docKey))!),
      0,
    );
    const spot = getHexNeighbors(loaded.heroCoordinates!).find((hex) => {
      const tile = loaded.map.tiles.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return !!tile && tokenIdOn(loaded.map, tile) === null && tile.terrain === 'ground';
    })!;
    const tile = loaded.map.tiles.find(
      (t) =>
        t.coordinates.columnIndex === spot.columnIndex && t.coordinates.rowIndex === spot.rowIndex,
    )!;
    putTestToken(
      loaded.map,
      tile,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.SKELETON_PACK, spot),
        HEXOBJECT_KEYS.SKELETON_PACK,
      ),
    );
    tile.isRevealed = true;
    await kit.db.transaction((tx) =>
      writeServerDocument(tx, expeditionId, docKey, JSON.stringify(serializeWorldDocument(loaded))),
    );
    const attack = await send(userId, heroId, 'WORLD_ACTION', {
      coordinates: spot,
      actionType: EHexActionTypeForTests.ATTACK,
      toolKey: HEXOBJECT_KEYS.HAND,
    });
    expect(attack.result).toBe('applied');
    const started = await send(userId, heroId, 'WORLD_BATTLE', { kind: 'start' });
    expect(started.result).toBe('applied');
    return { userId, heroId, expeditionId, docKey, spot, started };
  }

  it.skip('REQ-SAVE-03 an open battle and its source board keep their stored documents after re-saving', async () => {
    const { expeditionId, docKey, started } = await openBattle(0, 'silesia');
    const boardId = battleBoardMapId(battleStepsOf(started)[0].battle!.id);
    const mapId = docKey.slice('srv-world:'.length);
    const keys = [docKey, boardId];
    const stored = await Promise.all(
      keys.map((key) => readServerDocument(kit.db, expeditionId, key)),
    );
    const loaded = await readStoredWorld(kit.db, expeditionId, mapId);
    await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, loaded));
    for (const [index, key] of keys.entries()) {
      expect(JSON.parse((await readServerDocument(kit.db, expeditionId, key))!)).toEqual(
        JSON.parse(stored[index]!),
      );
    }
  });

  it.skip('REQ-SAVE-06 diagnoses an unsupported battle format separately from damaged battle data', async () => {
    const { userId, heroId, expeditionId, started } = await openBattle(0, 'silesia');
    const boardId = battleBoardMapId(battleStepsOf(started)[0].battle!.id);
    const current = JSON.parse(
      (await readServerDocument(kit.db, expeditionId, boardId))!,
    ) as Record<string, unknown>;
    for (const [document, code] of [
      [{ ...current, format: undefined }, 'SAVE_FORMAT_UNSUPPORTED'],
      [{ ...current, format: 'battle-before-field' }, 'SAVE_FORMAT_UNSUPPORTED'],
      [{ ...current, board: null }, 'SAVE_DOCUMENT_INVALID'],
      [{ ...current, sourceMapId: 'other-map' }, 'SAVE_DOCUMENT_INVALID'],
    ] as const) {
      await kit.db.transaction((tx) =>
        writeServerDocument(tx, expeditionId, boardId, JSON.stringify(document)),
      );
      await expect(world.snapshot(userId, heroId)).rejects.toMatchObject({ code });
    }
  });

  it.skip('REQ-SRV-BTL-004 saves a used potion during battle and closing never spends it again', async () => {
    process.env.HEXOFLAT_E2E_FIXTURES = '1';
    try {
      const { userId, heroId, expeditionId, docKey, started } = await openBattle(2);
      const boardId = battleBoardMapId(battleStepsOf(started)[0].battle!.id);
      const source = JSON.parse((await readServerDocument(kit.db, expeditionId, docKey))!) as {
        battle: unknown;
      };
      expect(source.battle).toEqual({ boardId });
      const record = JSON.parse((await readServerDocument(kit.db, expeditionId, boardId))!) as {
        state: unknown;
        board: { actors: { layer: string; state: { id: string } }[] };
      };
      expect(record).toMatchObject({
        boardId,
        owner: 'BATTLE',
        state: { boardId },
      });
      expect(record.state).not.toHaveProperty('field');
      expect(record.state).not.toHaveProperty('creatures');
      expect(record.board.actors.find(({ state }) => state.id === heroId)?.layer).toBe('ACTOR');
      const { battleView } = (await world.battleFixture(userId, heroId, {
        kind: 'hero-turn',
        will: BATTLE_RULES.willPerTurn,
      })) as { battleView: unknown };
      const reloaded = new WorldService(kit.db, kit.heroes);
      const restored = (await reloaded.snapshot(userId, heroId)) as { battleView: unknown };
      expect(JSON.parse(JSON.stringify(restored.battleView))).toEqual(
        JSON.parse(JSON.stringify(battleView)),
      );
      await send(userId, heroId, 'WORLD_BATTLE', {
        kind: 'hero',
        action: { kind: 'set-hands', right: 'health-potion', left: null },
      });
      const used = await send(userId, heroId, 'WORLD_BATTLE', {
        kind: 'hero',
        action: { kind: 'use-item', hand: 'right' },
      });
      expect(used.result).toBe('applied');
      expect(used.hero).toEqual(started.hero);
      expect(used.events.map(({ type }) => type)).toContain('ITEM_CONSUMED');
      const inventory = (await kit.service.snapshot(userId, heroId)).aggregates.inventory;
      const { equip, bag } = inventory!.state as InventoryState;
      expect(equip.weapon).toBeNull();
      expect(bag.filter((item) => item?.key === HEXOBJECT_KEYS.HEALTH_BOTTLE)).toMatchObject([
        { amount: 1 },
      ]);

      await world.battleFixture(userId, heroId, { kind: 'finish', outcome: 'victory' });
      const closed = await send(userId, heroId, 'WORLD_BATTLE', { kind: 'close' });
      expect(closed.result).toBe('applied');
      expect(closed.hero).toEqual(started.hero);
      expect(closed.events.map(({ type }) => type)).not.toContain('ITEM_CONSUMED');
      expect(await readServerDocument(kit.db, expeditionId, boardId)).toBeNull();
      expect((await kit.service.snapshot(userId, heroId)).aggregates.inventory).toEqual(inventory);
    } finally {
      delete process.env.HEXOFLAT_E2E_FIXTURES;
    }
  });

  it.skip('REQ-LOOT-076 a won battle restores as an ended victory and closes by freeing the squad hex', async () => {
    process.env.HEXOFLAT_E2E_FIXTURES = '1';
    try {
      const { userId, heroId, expeditionId, docKey, spot } = await openBattle();
      await world.battleFixture(userId, heroId, { kind: 'finish', outcome: 'victory' });
      const snapshot = (await world.snapshot(userId, heroId)) as {
        battleView: { phase: string; outcome: string } | null;
      };
      expect(snapshot.battleView).toMatchObject({ phase: 'ended', outcome: 'victory' });
      const closed = await send(userId, heroId, 'WORLD_BATTLE', { kind: 'close' });
      expect(closed.result).toBe('applied');
      expect(closed.events.map((event) => event.type)).toContain('SQUAD_DEFEATED');
      const stored = deserializeWorld(
        JSON.parse((await readServerDocument(kit.db, expeditionId, docKey))!),
        0,
      );
      const tile = stored.map.tiles.find(
        (t) =>
          t.coordinates.columnIndex === spot.columnIndex &&
          t.coordinates.rowIndex === spot.rowIndex,
      )!;
      expect(tokenOn(stored.map, tile)).toBeNull();
      expect(stored.battle).toBeNull();
      const after = (await world.snapshot(userId, heroId)) as { battleView: unknown };
      expect(after.battleView).toBeNull();
    } finally {
      delete process.env.HEXOFLAT_E2E_FIXTURES;
    }
  });

  it.skip.each(['login', 'leave'] as const)(
    'REQ-HERO-08 persists the fallen hero until %s and settles the source squad once',
    async (exit) => {
      const { userId, heroId, expeditionId, docKey, spot } = await openBattle(0, 'silesia');
      const mapId = docKey.slice('srv-world:'.length);
      const squadAt = async () => {
        const held = await readStoredWorld(kit.db, expeditionId, mapId);
        const tile = held.map.tiles.find(
          ({ coordinates }) =>
            coordinates.columnIndex === spot.columnIndex && coordinates.rowIndex === spot.rowIndex,
        )!;
        return tokenOn(held.map, tile);
      };
      const squadId = (await squadAt())!.id;
      const held = await readStoredWorld(kit.db, expeditionId, mapId);
      const battle = held.battle!;
      const hero = participantsOf(battle).find(({ id }) => id === heroId)!;
      const enemy = participantsOf(battle).find(({ side }) => side === 'enemies')!;
      setHp(hero, 1);
      const beside = hexNeighbours(positionOf(battle, hero)).find((hex) => isFreeHex(battle, hex))!;
      moveParticipant(battle, enemy, beside);
      giveTurn(battle, [enemy.id, ...battle.order.filter((id) => id !== enemy.id)]);
      battle.turnClockMs = Date.now();
      await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));
      let struck = await send(userId, heroId, 'WORLD_BATTLE', { kind: 'run-enemy-turn' });
      if (battleStepsOf(struck).at(-1)?.battle?.reaction?.stage === 'block') {
        struck = await send(userId, heroId, 'WORLD_BATTLE', {
          kind: 'hero',
          action: { kind: 'take-hit' },
        });
      }
      expect(struck.result).toBe('applied');
      expect(battleStepsOf(struck).at(-1)?.battle).toMatchObject({
        phase: 'ended',
        outcome: 'defeat',
      });

      const rawBattle = await readServerDocument(kit.db, expeditionId, battle.boardId);
      const saved = battleOfDocument(JSON.parse(rawBattle!) as unknown, battle.boardId, mapId);
      expect(saved?.document.board.actors.find(({ state }) => state.id === heroId)).toMatchObject({
        layer: 'TOP',
        state: { id: heroId, hp: 0 },
      });
      const reloaded = new WorldService(kit.db, kit.heroes);
      expect(await reloaded.snapshot(userId, heroId)).toMatchObject({
        battleView: { phase: 'ended', outcome: 'defeat' },
      });
      if (exit === 'leave') {
        const left = await send(userId, heroId, 'WORLD_BATTLE', { kind: 'close' });
        expect(left.result).toBe('applied');
        expect(left.travel?.locationKey).toBe('camping');
      }

      for (let login = 0; login < 2; login++) {
        await reloaded.settleDefeat(userId, heroId);
        expect(await squadAt()).toMatchObject({ id: squadId, creature: { attempts: 1 } });
        const { aggregates } = await kit.service.snapshot(userId, heroId);
        expect(aggregates.progress!.state).toMatchObject({
          health: { current: 1 },
          presence: { locationKey: 'camping' },
        });
      }
    },
  );

  describe('with grave loot on', () => {
    const originalRules = BATTLE_RULES;
    const tables = LOOT_TABLES as Record<string, unknown>;
    const realWarriorTable = tables[SKELETON_WARRIOR_TABLE_ID];

    beforeAll(() => {
      world.battleRules = { ...originalRules, graveLootEnabled: true };
      tables[SKELETON_WARRIOR_TABLE_ID] = lootTableSchema.parse({
        id: SKELETON_WARRIOR_TABLE_ID,
        rolls: [1, 1],
        guaranteed: [{ itemKey: HEXOBJECT_KEYS.COINS, amount: [5, 5] }],
        entries: [{ itemKey: HEXOBJECT_KEYS.COINS, weight: 1, amount: [1, 1] }],
      });
    });
    afterAll(() => {
      world.battleRules = originalRules;
      tables[SKELETON_WARRIOR_TABLE_ID] = realWarriorTable;
    });

    interface Collected {
      userId: string;
      heroId: string;
      expeditionId: string;
      docKey: string;
      grave: IHexCoordinates;
      sourceHero: WorldResponse['hero'];
      squadHex: IHexCoordinates;
    }

    async function won(): Promise<Collected> {
      process.env.HEXOFLAT_E2E_FIXTURES = '1';
      const opened = await openBattle();
      await world.battleFixture(opened.userId, opened.heroId, {
        kind: 'finish',
        outcome: 'victory',
      });
      const { userId, heroId, expeditionId, docKey } = opened;
      const held = await storedAt(expeditionId, docKey);
      const roomy = (hex: IHexCoordinates) =>
        hexNeighbours(hex).filter((n) => isFreeHex(held.battle!, n)).length;
      const grave = [...held.battle!.collect!.graves].sort((a, b) => roomy(b.hex) - roomy(a.hex))[0]
        .hex;
      const hero = participantsOf(held.battle!).find((c) => c.side === 'heroes')!;
      setHp(hero, 3);
      moveParticipant(
        held.battle!,
        hero,
        hexNeighbours(grave).find((hex) => isFreeHex(held.battle!, hex, hero.id))!,
      );
      await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));
      return {
        userId,
        heroId,
        expeditionId,
        docKey,
        grave,
        sourceHero: opened.started.hero,
        squadHex: opened.spot,
      };
    }

    afterAll(() => {
      delete process.env.HEXOFLAT_E2E_FIXTURES;
    });

    const storedAt = async (expeditionId: string, docKey: string) =>
      readStoredWorld(kit.db, expeditionId, docKey.slice('srv-world:'.length));

    async function loot(
      c: Collected,
      options: { commandId?: string; revision?: number } = {},
    ): Promise<WorldResponse> {
      const grave = c.grave;
      const revision =
        options.revision ??
        (await kit.service.snapshot(c.userId, c.heroId)).aggregates.progress!.revision;
      return world.execute(c.userId, {
        commandId: options.commandId ?? randomUUID(),
        heroId: c.heroId,
        aggregate: 'progress',
        expectedRevision: revision,
        command: {
          type: 'WORLD_BATTLE',
          payload: { heroId: c.heroId, kind: 'hero', action: { kind: 'loot-grave', hex: grave } },
        },
      });
    }

    const view = async (c: Collected) =>
      ((await world.snapshot(c.userId, c.heroId)) as { battleView: Record<string, unknown> })
        .battleView;

    it.skip('REQ-LOOT-092 the same commandId twice gives one loot set and a replayed marker', async () => {
      const c = await won();
      const revision = (await kit.service.snapshot(c.userId, c.heroId)).aggregates.progress!
        .revision;
      const commandId = randomUUID();
      const first = await loot(c, { commandId, revision });
      expect(first.result).toBe('applied');
      const placed = (await view(c)).collect as { items: unknown[] };
      const again = await loot(c, { commandId, revision });
      expect(again).toMatchObject({ result: 'applied', replayed: true });
      expect(((await view(c)).collect as { items: unknown[] }).items).toEqual(placed.items);
    });

    it.skip('REQ-LOOT-115 a replayed loot between two views keeps the battle document and the same view', async () => {
      const c = await won();
      const revision = (await kit.service.snapshot(c.userId, c.heroId)).aggregates.progress!
        .revision;
      const commandId = randomUUID();
      expect((await loot(c, { commandId, revision })).result).toBe('applied');
      const first = await view(c);
      const boardId = battleBoardMapId(String(first.id));
      expect(await loot(c, { commandId, revision })).toMatchObject({ replayed: true });
      expect(await readServerDocument(kit.db, c.expeditionId, boardId)).not.toBeNull();
      expect(await view(c)).toEqual(first);
      expect(await loot(c, { commandId, revision })).toMatchObject({ replayed: true });
      expect(await view(c)).toEqual(first);
      expect(await readServerDocument(kit.db, c.expeditionId, boardId)).not.toBeNull();
    });

    it.skip('REQ-LOOT-093 two different commandIds at once let exactly one succeed', async () => {
      const c = await won();
      const revision = (await kit.service.snapshot(c.userId, c.heroId)).aggregates.progress!
        .revision;
      const results = await Promise.all([loot(c, { revision }), loot(c, { revision })]);
      expect(results.filter((r) => r.result === 'applied')).toHaveLength(1);
      const graves = ((await view(c)).collect as { graves: { examined: boolean }[] }).graves;
      expect(graves.filter((g) => g.examined)).toHaveLength(1);
    });

    it.skip('REQ-LOOT-094 no answer and no projection carries the seed, a table or a discarded drop', async () => {
      const c = await won();
      const answer = await loot(c);
      const held = await storedAt(c.expeditionId, c.docKey);
      const seed = held.battle!.seed;
      for (const text of [JSON.stringify(answer), JSON.stringify(await view(c))]) {
        expect(text).not.toContain(seed);
        expect(text).not.toContain('-loot');
        expect(text).not.toContain('"guaranteed"');
        expect(text).not.toContain('"rolls"');
        expect(text).not.toContain('"entries"');
        expect(text).not.toContain('"tables"');
        expect(text).not.toContain('"fallen"');
        expect(text).not.toContain('lootEnabled');
      }
    });

    it.skip('REQ-LOOT-095 another account is FORBIDDEN and the grave stays unexamined', async () => {
      const c = await won();
      const other = await kit.newPlayer();
      const grave = c.grave;
      await expect(
        world.execute(other.userId, {
          commandId: randomUUID(),
          heroId: c.heroId,
          aggregate: 'progress',
          expectedRevision: 0,
          command: {
            type: 'WORLD_BATTLE',
            payload: { heroId: c.heroId, kind: 'hero', action: { kind: 'loot-grave', hex: grave } },
          },
        }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(
        ((await view(c)).collect as { graves: { examined: boolean }[] }).graves[0].examined,
      ).toBe(false);
    });

    it.skip('REQ-LOOT-096 a restored session shows the same graves, items, quantities and hero hex before and after', async () => {
      const c = await won();
      const before = await view(c);
      expect(await view(c)).toEqual(before);
      expect(before).toMatchObject({ phase: 'ended', outcome: 'victory', lootLeft: true });
      await loot(c);
      const after = await view(c);
      expect(await view(c)).toEqual(after);
      const held = await storedAt(c.expeditionId, c.docKey);
      const hero = participantsOf(held.battle!).find((cr) => cr.side === 'heroes')!;
      const restoredHero = (after.creatures as { side: string; pos: unknown }[]).find(
        (cr) => cr.side === 'heroes',
      )!;
      expect(restoredHero.pos).toEqual(positionOf(held.battle!, hero));
      expect((after.collect as { items: unknown[] }).items.length).toBeGreaterThan(0);
    });

    it.skip('REQ-LOOT-097 a refused loot answers with the code and changes nothing', async () => {
      const c = await won();
      await loot(c);
      const after = await view(c);
      const again = await loot(c);
      expect(again.result).toBe('rejected');
      expect(await view(c)).toEqual(after);
    });

    it.skip('REQ-LOOT-098 a pickup writes the bag and a ledger row, a close keeps the bag', async () => {
      const c = await won();
      const inspected = await loot(c);
      expect(inspected.result).toBe('applied');
      expect(
        battleStepsOf(inspected)
          .at(-1)
          ?.battle?.creatures.find(({ id }) => id === c.heroId)?.pos,
      ).toEqual(c.grave);
      expect(
        (await kit.service.snapshot(c.userId, c.heroId)).aggregates.progress!.state,
      ).toMatchObject({ health: { current: 1.5 } });
      const held = await storedAt(c.expeditionId, c.docKey);
      const battle = held.battle!;
      const item = battle.collect!.items[0];
      const hero = participantsOf(battle).find((cr) => cr.side === 'heroes')!;
      moveParticipant(
        battle,
        hero,
        hexNeighbours(item.hex).find((hex) => isFreeHex(battle, hex, hero.id))!,
      );
      await kit.db.transaction((tx) => saveWorldDocument(tx, c.expeditionId, held));
      const revision = (await kit.service.snapshot(c.userId, c.heroId)).aggregates.progress!
        .revision;
      const picked = await world.execute(c.userId, {
        commandId: randomUUID(),
        heroId: c.heroId,
        aggregate: 'progress',
        expectedRevision: revision,
        command: {
          type: 'WORLD_BATTLE',
          payload: {
            heroId: c.heroId,
            kind: 'hero',
            action: { kind: 'pickup-loot', hex: item.hex },
          },
        },
      });
      expect(picked.result).toBe('applied');
      const rows = await kit.db.select().from(itemLedger).where(eq(itemLedger.heroId, c.heroId));
      expect(rows.some((row) => row.itemKey === item.itemKey && row.reason === 'pickup')).toBe(
        true,
      );
      const bag = (await kit.service.snapshot(c.userId, c.heroId)).aggregates.inventory!;
      const closed = await world.execute(c.userId, {
        commandId: randomUUID(),
        heroId: c.heroId,
        aggregate: 'progress',
        expectedRevision: (await kit.service.snapshot(c.userId, c.heroId)).aggregates.progress!
          .revision,
        command: { type: 'WORLD_BATTLE', payload: { heroId: c.heroId, kind: 'close' } },
      });
      expect(closed.result).toBe('applied');
      expect(closed.hero).toEqual(c.sourceHero);
      expect(closed.events.map(({ type }) => type)).toEqual(['SQUAD_DEFEATED', 'BATTLE_CLOSED']);
      const source = await storedAt(c.expeditionId, c.docKey);
      const squadCell = source.map.tiles.find(
        ({ coordinates }) =>
          coordinates.columnIndex === c.squadHex.columnIndex &&
          coordinates.rowIndex === c.squadHex.rowIndex,
      )!;
      expect(tokenOn(source.map, squadCell)).toBeNull();
      expect(
        (await kit.service.snapshot(c.userId, c.heroId)).aggregates.progress!.state,
      ).toMatchObject({ health: { current: 1.5 } });
      expect((await kit.service.snapshot(c.userId, c.heroId)).aggregates.inventory!.state).toEqual(
        bag.state,
      );
      expect(
        ((await world.snapshot(c.userId, c.heroId)) as { battleView: unknown }).battleView,
      ).toBeNull();
    });

    it('REQ-LOOT-099 the exit warning milestone is set once and a repeat changes nothing', async () => {
      const { userId, heroId } = await kit.newPlayer();
      const send = async () => {
        const revision = (await kit.service.snapshot(userId, heroId)).aggregates.progress!.revision;
        const command = envelope(heroId, 'ACK_GRAVE_EXIT_WARNING', {}, revision, {
          aggregate: 'progress',
        });
        delete (command.command.payload as { revision?: number }).revision;
        return kit.service.execute(userId, command);
      };
      const first = await send();
      expect(first.result).toBe('applied');
      const state = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
      expect(
        (state.state as { graveExitWarningAcknowledged: boolean }).graveExitWarningAcknowledged,
      ).toBe(true);
      const second = await send();
      expect(second.result).toBe('applied');
      const again = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
      expect(again.revision).toBe(state.revision);
      expect(again.state).toEqual(state.state);
    });
  });
});
