import { restoreTestWorldBattle } from './battle-world-test-setup';
import { GameBoards } from './game-boards';
import { reloadedBattle } from '../battle/battle-entry-test-setup';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { battleWith, hero, skeleton } from '../battle/battle-test-setup';
import { DESCEND, enter, move, NORTH } from '../delves/delve-test-setup';
import { toAggregate } from '../inventory/inventory-adapter';
import { grantToDraft } from '../inventory/apply-stock';
import { emptyInventoryState } from '../inventory/inventory-state';
import { countItem } from '../inventory/plan-stock';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { createDelveWorld } from './delve-world';
import { fleePortalWorld } from './flee-portal-world';
import {
  closePortalWorld,
  enterPortalWorld,
  openPortalWorld,
  type PortalRun,
} from './portal-world';
import { serializeWorld, type ServerWorld } from './server-world';
import { travelWorld } from './travel';
import type { WorldRun } from './world-commands';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import {
  createServerWorld,
  createServerWorldWithoutHero,
  standTestHeroBack,
  teleportHero,
  withTestHeroBack,
} from './hero-presence-test-setup';

const HERO = 'hero-1';

function withScroll() {
  const inventory = emptyInventoryState(HERO);
  const draft = { current: inventory, events: [] as never[] };
  grantToDraft(draft, HEXOBJECT_KEYS.RETURN_SCROLL, 2, 'dev');
  return draft.current;
}

function baseRun(world: ServerWorld): WorldRun {
  const progress = emptyProgressState(HERO);
  progress.knowledge.skills = { a_crest: 1, a_teleport: 6 };
  return { world, progress, inventory: withScroll(), heroId: HERO, now: 1_000 };
}

function finders(known: ServerWorld[]) {
  return {
    loadStored: (key: LocationKey) => known.find((w) => w.locationKey === key) ?? null,
    loadById: (id: string) => known.find((w) => w.mapId === id) ?? null,
    create: (key: LocationKey) =>
      createServerWorld(key, `fresh-${key}`, 'seed', HERO, NO_GEAR, testGame()),
  };
}

function freeBeside(world: ServerWorld) {
  return getHexNeighbors(world.heroCoordinates!).find((hex) => {
    const tile = world.map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(hex));
    return !!tile && tile.terrain === 'ground' && tokenIdOn(world.map, tile) === null && !tile.exit;
  })!;
}

function portalHexes(world: ServerWorld) {
  return world.map.tiles
    .filter((tile) => tokenOn(world.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.RETURN_PORTAL)
    .map((tile) => coordinateKey(tile.coordinates));
}

function inDelve(): PortalRun {
  const entry = enter(undefined);
  const down = move(entry.delves, DESCEND);
  const upper = createDelveWorld(entry.delves.records[NORTH], HERO, NO_GEAR, testGame());
  const cave = withTestHeroBack(
    createDelveWorld(down.delves.records[NORTH], HERO, NO_GEAR, testGame()),
  );
  const camp = createServerWorldWithoutHero('camping', 'camp-1', 'seed', HERO, NO_GEAR, testGame());
  const run = baseRun(cave);
  run.progress.delves = down.delves;
  return { ...run, ...finders([upper, cave, camp]), game: testGame() };
}

function withBattle(run: PortalRun): PortalRun {
  run.world.battle = battleWith([
    hero({ columnIndex: 9, rowIndex: 8 }, { id: HERO, hp: 5 }),
    skeleton('enemy', { columnIndex: 10, rowIndex: 8 }),
  ]);
  run.progress.health.current = 2.5;
  return run;
}

describe('REQ-BT-10 fleeing a battle takes its board away', () => {
  it.skip('REQ-BT-10 the Return Scroll flee leaves no battle board behind', () => {
    const run = withBattle(inDelve());
    const battle = run.world.battle!;
    const game = GameBoards.ofBoard(run.world.map);
    run.world = restoreTestWorldBattle(run.world, { ...run.world, battle: reloadedBattle(battle) });
    const boardId = battle.boardId;
    const out = fleePortalWorld(run, { battleId: run.world.battle!.id, closedUntilDay: 2 });
    if (!out.ok) throw new Error(out.code);
    expect(game.boardOf(boardId)).toBeNull();
    for (const world of [out.departed, out.destination]) {
      expect(world.battle).toBeNull();
      expect(world.owner).not.toBe('BATTLE');
      expect(JSON.stringify(serializeWorld(world))).not.toContain('"field"');
    }
  });
});

describe('REQ-DELVE-004 Return Scroll', () => {
  it.skip.each([false, true])(
    'REQ-DELVE-009 returns to the saved level and hex (old link: %s)',
    (oldLink) => {
      const run = inDelve();
      const { mapId, heroCoordinates } = run.world;
      const target = freeBeside(run.world);
      const opened = openPortalWorld(run, target);
      if (!opened.ok) throw new Error(opened.code);
      expect(opened.progress.portal?.campHex).not.toBeNull();
      if (oldLink) opened.progress.portal!.campHex = null;

      const there = enterPortalWorld({ ...run, ...opened });
      if (!there.ok) throw new Error(there.code);
      expect(there.destination.locationKey).toBe('camping');
      expect(there.removed).toEqual([]);
      expect(there.progress.delves?.records[NORTH].status).toBe('OPEN');
      expect(portalHexes(there.destination)).toHaveLength(1);

      const back = enterPortalWorld({ ...run, ...there, world: there.destination });
      if (!back.ok) throw new Error(back.code);
      expect(back.destination).toMatchObject({ mapId, heroCoordinates });
      expect(back.progress.presence).toMatchObject({ mapId, coordinates: heroCoordinates });
      expect(back.progress.portal).toBeNull();
      expect(back.progress.delves?.records[NORTH]).toEqual(run.progress.delves?.records[NORTH]);
      expect(portalHexes(back.destination)).toEqual([]);
      expect(portalHexes(there.destination)).toEqual([]);
    },
  );

  it.skip.each(['cave', 'silesia'] as const)(
    'refuses a scroll during a battle in %s',
    (location) => {
      const run =
        location === 'cave'
          ? inDelve()
          : baseRun(createServerWorld(location, 'land', 'seed', HERO, NO_GEAR, testGame()));
      run.world.battle = battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }),
        skeleton('enemy', { columnIndex: 10, rowIndex: 8 }),
      ]);

      expect(openPortalWorld(run, freeBeside(run.world))).toMatchObject({
        ok: false,
        code: 'BATTLE_OPEN',
      });
      expect(countItem(toAggregate(run.inventory), HEXOBJECT_KEYS.RETURN_SCROLL)).toBe(2);
      expect(run.progress.knowledge.current).toBe(50);
    },
  );

  it.skip('REQ-DELVE-009 fleeing keeps the hearts, closes the delve and releases every level', () => {
    const run = withBattle(inDelve());
    const battle = run.world.battle!;
    const opened = run.progress.delves!.records[NORTH];
    const out = fleePortalWorld(run, { battleId: battle.id, closedUntilDay: 2 });
    if (!out.ok) throw new Error(out.code);

    expect(out.destination.locationKey).toBe('camping');
    expect(out.progress.presence?.mapId).toBe(out.destination.mapId);
    expect(out.progress.health.current).toBe(2.5);
    expect(out.progress.knowledge.current).toBe(45);
    expect(countItem(toAggregate(out.inventory), HEXOBJECT_KEYS.RETURN_SCROLL)).toBe(1);
    expect(out.progress.delves?.records[NORTH]).toMatchObject({
      status: 'CLOSED',
      closedUntilDay: 2,
      levels: [],
    });
    expect(out.removed).toEqual(opened.levels.flatMap(({ mapId }) => (mapId ? [mapId] : [])));
    expect(out.departed).toMatchObject({ battle: null, engagement: null });
    expect(portalHexes(out.destination)).toEqual([]);
    expect(out.events.find(({ type }) => type === 'BATTLE_CLOSED')?.payload).toMatchObject({
      outcome: 'flee',
      kills: 0,
    });
    expect(out.events.find(({ type }) => type === 'DELVE_CLOSED')?.payload).toMatchObject({
      reason: 'FLEE',
      closedUntilDay: 2,
    });
    expect(out.events.some(({ type }) => type === 'CREATURE_FELL' || type === 'LOOT_DROPPED')).toBe(
      false,
    );
  });

  it.skip('REQ-DELVE-009 refuses a stale quote, a finished battle and a battle outside a delve', () => {
    const run = withBattle(inDelve());
    const battle = run.world.battle!;
    const quote = { battleId: battle.id, closedUntilDay: 2 };
    expect(fleePortalWorld(run, { ...quote, closedUntilDay: 1 })).toMatchObject({
      ok: false,
      code: 'FLEE_DAY_CHANGED',
    });

    const surface = createServerWorld('silesia', 'silesia-1', 'seed', HERO, NO_GEAR, testGame());
    surface.battle = battle;
    expect(fleePortalWorld({ ...run, world: surface }, quote)).toMatchObject({
      ok: false,
      code: 'NOT_IN_DELVE',
    });

    battle.phase = 'ended';
    expect(fleePortalWorld(run, quote)).toMatchObject({ ok: false, code: 'BATTLE_CHANGED' });
    expect(countItem(toAggregate(run.inventory), HEXOBJECT_KEYS.RETURN_SCROLL)).toBe(2);
    expect(run.progress.knowledge.current).toBe(50);
  });

  it.skip('REQ-DELVE-009 cannot flee without Teleport and enough Will for the scroll', () => {
    const run = withBattle(inDelve());
    const quote = { battleId: run.world.battle!.id, closedUntilDay: 2 };
    run.progress.knowledge.current = 4;
    expect(fleePortalWorld(run, quote)).toMatchObject({ ok: false, code: 'INSUFFICIENT_WILL' });
    run.progress.knowledge.skills = {};
    expect(fleePortalWorld(run, quote)).toMatchObject({ ok: false, code: 'NOT_AN_ANGEL' });
    expect(run.progress.delves?.records[NORTH].status).toBe('OPEN');
    expect(countItem(toAggregate(run.inventory), HEXOBJECT_KEYS.RETURN_SCROLL)).toBe(2);
  });
});

describe('a portal on the server', () => {
  it.skip('opens beside the hero: a scroll and the Will go, the link is kept in the progress @needs-tokens:portal', () => {
    const silesia = createServerWorld('silesia', 'silesia-1', 'seed', HERO, NO_GEAR, testGame());
    const target = freeBeside(silesia);
    const opened = openPortalWorld(baseRun(silesia), target);
    if (!opened.ok) throw new Error(opened.code);
    expect(portalHexes(opened.world)).toEqual([coordinateKey(target)]);
    expect(opened.progress.portal).toMatchObject({
      originLocationKey: 'silesia',
      originMapId: 'silesia-1',
    });
    expect(countItem(toAggregate(opened.inventory), HEXOBJECT_KEYS.RETURN_SCROLL)).toBe(1);
    expect(opened.progress.knowledge.current).toBe(45);
  });

  it.skip('refuses without the skill, without a scroll, in the camp and with a portal already open @needs-tokens:portal', () => {
    const silesia = createServerWorld('silesia', 'silesia-1', 'seed', HERO, NO_GEAR, testGame());
    const target = freeBeside(silesia);
    const noSkill = baseRun(silesia);
    noSkill.progress.knowledge.skills = {};
    expect(openPortalWorld(noSkill, target)).toMatchObject({ ok: false, code: 'NOT_AN_ANGEL' });
    const noScroll = { ...baseRun(silesia), inventory: emptyInventoryState(HERO) };
    expect(openPortalWorld(noScroll, target)).toMatchObject({ ok: false, code: 'NO_SCROLL' });
    const camp = createServerWorld('camping', 'camp-1', 'seed', HERO, NO_GEAR, testGame());
    expect(openPortalWorld(baseRun(camp), freeBeside(camp))).toMatchObject({
      ok: false,
      code: 'IN_CAMPING',
    });
    const opened = openPortalWorld(baseRun(silesia), target);
    if (!opened.ok) throw new Error(opened.code);
    const again = {
      ...baseRun(opened.world),
      progress: opened.progress,
      inventory: opened.inventory,
    };
    expect(openPortalWorld(again, freeBeside(opened.world))).toMatchObject({
      ok: false,
      code: 'PORTAL_ALREADY_OPEN',
    });
  });

  it.skip('takes the hero to the camp, puts the camp portal beside him, and back again closes both @needs-tokens:portal', () => {
    const silesia = createServerWorld('silesia', 'silesia-1', 'seed', HERO, NO_GEAR, testGame());
    const camp = createServerWorld('camping', 'camp-1', 'seed', HERO, NO_GEAR, testGame());
    const target = freeBeside(silesia);
    const opened = openPortalWorld(baseRun(silesia), target);
    if (!opened.ok) throw new Error(opened.code);
    teleportHero(silesia, { ...opened.world.heroCoordinates! });

    const run: PortalRun = {
      ...baseRun(silesia),
      progress: opened.progress,
      inventory: opened.inventory,
      ...finders([silesia, camp]),
      game: testGame(),
    };
    const there = enterPortalWorld(run);
    if (!there.ok) throw new Error(there.code);
    expect(there.destination.locationKey).toBe('camping');
    expect(portalHexes(there.destination)).toHaveLength(1);
    expect(there.progress.portal?.campHex).not.toBeNull();
    expect(there.progress.presence).toMatchObject({ locationKey: 'camping' });

    const back = enterPortalWorld({
      ...baseRun(there.destination),
      progress: there.progress,
      ...finders([silesia, there.destination]),
      game: testGame(),
    });
    if (!back.ok) throw new Error(back.code);
    expect(back.destination.mapId).toBe('silesia-1');
    expect(back.progress.portal).toBeNull();
    expect(portalHexes(back.destination)).toEqual([]);
    expect(portalHexes(there.destination)).toEqual([]);
  });

  it('refuses to enter far from a portal or without one', () => {
    const silesia = createServerWorld('silesia', 'silesia-1', 'seed', HERO, NO_GEAR, testGame());
    const run: PortalRun = { ...baseRun(silesia), ...finders([silesia]), game: testGame() };
    expect(enterPortalWorld(run)).toMatchObject({ ok: false, code: 'NO_PORTAL' });
  });
});

describe('a portal closed on the server', () => {
  it('is closed by crossing a board edge, which removes the portal hex it left behind', () => {
    const silesia = createServerWorld('silesia', 'silesia-1', 'seed', HERO, NO_GEAR, testGame());
    const target = freeBeside(silesia);
    const opened = openPortalWorld(baseRun(silesia), target);
    if (!opened.ok) throw new Error(opened.code);
    const exit = silesia.map.tiles.find((tile) => tile.exit)!;
    teleportHero(silesia, { ...exit.coordinates });
    const crossed = travelWorld(
      { ...baseRun(silesia), progress: opened.progress, ...finders([]), game: testGame() },
      { kind: 'exit' },
    );
    if (!crossed.ok) throw new Error(crossed.code);
    expect(crossed.progress.portal).toBeNull();
    expect(portalHexes(silesia)).toEqual([]);
    expect(crossed.events.map((e) => e.type)).toContain('PORTAL_CLOSED');
  });

  it.skip('is closed on death, wherever the other end was, and does nothing without a portal @needs-tokens:portal', () => {
    const silesia = createServerWorld('silesia', 'silesia-1', 'seed', HERO, NO_GEAR, testGame());
    const camp = createServerWorld('camping', 'camp-1', 'seed', HERO, NO_GEAR, testGame());
    const opened = openPortalWorld(baseRun(silesia), freeBeside(silesia));
    if (!opened.ok) throw new Error(opened.code);
    const there = enterPortalWorld({
      ...baseRun(silesia),
      progress: opened.progress,
      inventory: opened.inventory,
      ...finders([silesia, camp]),
      game: testGame(),
    });
    if (!there.ok) throw new Error(there.code);
    const dead = closePortalWorld({
      ...baseRun(there.destination),
      progress: there.progress,
      ...finders([silesia]),
    });
    if (!dead.ok) throw new Error(dead.code);
    expect(dead.progress.portal).toBeNull();
    expect(portalHexes(silesia)).toEqual([]);
    expect(portalHexes(dead.world)).toEqual([]);
    expect(dead.touched?.map((w) => w.mapId)).toEqual(['silesia-1']);
    standTestHeroBack(silesia);
    expect(closePortalWorld({ ...baseRun(silesia), ...finders([]) })).toMatchObject({
      ok: false,
      code: 'NO_PORTAL',
    });
  });
});
