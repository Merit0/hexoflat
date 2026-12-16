import { describe, expect, it } from 'vitest';
import { WORLD_COMMAND_SCHEMAS } from '../aggregates/world-player-commands';
import { BATTLE_RULES } from '../battle/battle-content';
import { creatureById } from '../battle/battle-board';
import { testItemToken } from '../tokens/item-token-test-setup';
import { mintItem } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { findSquad } from '../squads/squad-state';
import { HERO, idAt } from '../squads/squad-test-setup';
import {
  deserializeWorld,
  diffTiles,
  projectDiffsForClient,
  projectTileForClient,
  projectWorldForClient,
  serializeWorld,
  snapshotTiles,
  stepWorld,
  type WorldRun,
} from './index';
import { testGame } from './game-boards-test-setup';
import { hpOf, handsOf, setHp, participantsOnSide, positionOf } from '../battle/participants';
import { engaged, ok, restoreWithHeroOnSource, started, Table } from './battle-world-test-setup';
import { GameBoards } from './game-boards';
import { standHeroAt } from './hero-presence';
import { battleBoardMapId } from '../battle/battle-field';
import { presenceOn } from './board-arrival';
import { servedTop } from './served-tile-test-setup';
import { tokenAtHex, tokenIdOn } from './token-commands';

const HERO_AT = { columnIndex: 3, rowIndex: 4 };
const SQUAD_AT = { columnIndex: 4, rowIndex: 4 };
const PACK = idAt(HEXOBJECT_KEYS.SKELETON_PACK, SQUAD_AT);

describe('REQ-SRV-BTL-001 a battle the server holds', () => {
  it.skip('REQ-HERO-01 K2 carries the same hero token at battle start, restore and close', () => {
    const table = new Table(engaged());
    const game = GameBoards.ofBoard(table.run.world.map);
    game.load(table.run.world);
    standHeroAt(table.run.world, HERO_AT);
    const hero = game.tokenById(HERO);
    expect(hero).not.toBeNull();
    ok(table.send({ kind: 'start', heroId: HERO }));
    const boardId = battleBoardMapId(table.battle.id);
    const board = game.boardOf(boardId)!;
    expect(table.battle).toHaveProperty('boardId', boardId);
    expect(table.battle).not.toHaveProperty('field');
    expect(table.battle).not.toHaveProperty('creatures');
    expect(game.tokenById(HERO)).toBe(hero);
    expect(game.placedOn(HERO)).toBe(boardId);
    expect(presenceOn(table.run.world).mapId).toBe(boardId);

    const { game: restoredGame, sourceHero } = restoreWithHeroOnSource(table.run);
    expect(sourceHero?.id).toBe(HERO);
    expect(restoredGame.tokenEvents.drain()).toMatchObject([
      {
        type: 'TOKEN_REMOVED',
        payload: {
          actor: 'CROUPIER',
          tokenId: HERO,
          boardId: table.run.world.mapId,
          at: HERO_AT,
          layer: 'ACTOR',
        },
      },
      {
        type: 'TOKEN_PLACED',
        payload: { actor: 'CROUPIER', tokenId: HERO, boardId, layer: 'ACTOR' },
      },
    ]);
    expect(restoredGame.placedOn(HERO)).toBe(boardId);
    expect(restoredGame.tokenById(HERO)).toBe(sourceHero);
    expect(restoredGame.tokenById(HERO)?.id).toBe(HERO);

    const enemies = participantsOnSide(table.battle, 'enemies');
    const enemy = enemies[0];
    const token = game.tokenById(enemy.id);
    expect(token).not.toBeNull();
    game.tokenEvents.drain();
    for (const defeated of enemies) setHp(defeated, 0);
    expect(
      game.tokenEvents
        .peek()
        .some(
          ({ type, payload }) =>
            type === 'TOKEN_STATE_CHANGED' &&
            payload.tokenId === enemy.id &&
            payload.boardId === boardId,
        ),
    ).toBe(true);
    expect(game.tokenById(enemy.id)).toBe(token);
    expect(token?.battleParticipant?.killed).toBe(true);
    expect(board.tiles.some((tile) => tokenIdOn(board, tile) === enemy.id)).toBe(true);
    expect(board.tiles.some((tile) => tokenIdOn(board, tile, 'ACTOR') === enemy.id)).toBe(false);

    table.battle.outcome = 'victory';
    table.battle.phase = 'ended';
    ok(table.send({ kind: 'close', heroId: HERO }));
    expect(game.tokenById(HERO)).toBe(hero);
    expect(game.tokens.placeOf(HERO)).toMatchObject({
      mapId: table.run.world.mapId,
      layer: 'ACTOR',
      tile: { coordinates: HERO_AT },
    });
    expect(game.boardOf(boardId)).toBeNull();
  });
});

describe('REQ-SRV-BTL-001 commands in a battle the server holds', () => {
  it.skip('starts from the server state: hero health and hands come from progress and inventory', () => {
    const run = engaged();
    run.progress.health.current = 2;
    const table = new Table(run);
    const out = ok(table.send({ kind: 'start', heroId: HERO }));
    const hero = creatureById(table.battle, HERO)!;
    expect(hpOf(hero)).toBe(4);
    expect(handsOf(hero).right?.key).toBe('sword');
    expect(handsOf(hero).left?.key).toBe('wooden-shield');
    expect(out.steps[0].battle?.viewer).toBe('heroes');
    expect(table.run.world.battle).not.toBeNull();
  });

  it('refuses a client that sends its own clock or its own hero', () => {
    const schema = WORLD_COMMAND_SCHEMAS.WORLD_BATTLE;
    const base = { type: 'WORLD_BATTLE', payload: { kind: 'start', heroId: HERO } };
    expect(schema.safeParse(base).success).toBe(true);
    expect(schema.safeParse({ ...base, payload: { ...base.payload, atMs: 1 } }).success).toBe(
      false,
    );
    expect(schema.safeParse({ ...base, payload: { ...base.payload, heroes: [] } }).success).toBe(
      false,
    );
  });

  it.skip('K6 keeps every secret out of the answer: seed, RNG, history, wounds, clocks', () => {
    const table = started('secret-world-a');
    table.playUntil('enemies');
    const out = ok(table.send({ kind: 'run-enemy-turn', heroId: HERO }, table.run.now + 1000));
    const text = JSON.stringify(out.steps);
    expect(text).not.toContain(table.battle.seed);
    expect(text).not.toContain(table.run.world.worldSeed);
    for (const key of ['"seed"', '"taskHistory"', '"wounds"', '"turnClockMs"']) {
      expect(text).not.toContain(key);
    }
  });

  it.skip('refuses a hero action during an enemy turn and changes nothing', () => {
    const table = started();
    table.playUntil('enemies');
    const before = JSON.stringify(table.battle);
    const out = table.hero({ kind: 'end-turn' }, table.run.now + 10);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.code).toBe('NOT_YOUR_TURN');
    expect(JSON.stringify(table.battle)).toBe(before);
  });

  it.skip('writes the hero hearts to progress.health after every step', () => {
    const table = started();
    for (let i = 0; i < 12 && table.battle.phase !== 'ended'; i += 1) {
      const at = table.run.now + 1000;
      if (table.active.side === 'heroes') table.hero({ kind: 'end-turn' }, at);
      else table.send({ kind: 'run-enemy-turn', heroId: HERO }, at);
      expect(table.run.progress.health.current * 2).toBe(hpOf(creatureById(table.battle, HERO)!));
    }
  });

  it.skip('refuses the world while the battle is open', () => {
    const table = started();
    const out = stepWorld(table.run, { columnIndex: 2, rowIndex: 4 });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.code).toBe('BATTLE_OPEN');
  });
});

function windowOpened(table: Table): void {
  for (let i = 0; i < 80 && !table.battle.reaction; i += 1) {
    const at = table.run.now + 1000;
    if (table.battle.phase === 'ended') break;
    if (table.active.side === 'heroes') table.hero({ kind: 'end-turn' }, at);
    else table.send({ kind: 'run-enemy-turn', heroId: HERO }, at);
  }
}

describe('REQ-SRV-BTL-002 the clock is the server clock', () => {
  it.skip('opens a block window from the moment of the answer and refuses an early timeout', () => {
    const table = started();
    windowOpened(table);
    const reaction = table.battle.reaction;
    expect(reaction).toBeDefined();
    expect(reaction!.deadlineMs).toBe(table.run.now + BATTLE_RULES.blockWindowMs);
    const early = table.hero({ kind: 'reaction-timeout' }, reaction!.deadlineMs - 1000);
    expect(early.ok).toBe(false);
    if (!early.ok) expect(early.code).toBe('TOO_EARLY');
  });

  it.skip('accepts an answer up to the deadline plus the grace and never after it', () => {
    const table = started();
    windowOpened(table);
    const { deadlineMs } = table.battle.reaction!;
    const at = deadlineMs + BATTLE_RULES.networkGraceMs;
    const edge = table.hero({ kind: 'take-hit' }, at);
    expect(edge.ok).toBe(true);
    if (edge.ok) expect(edge.rejected).toBeNull();
  });

  it.skip('settles a window that expired while the tab was closed as a hit, once', () => {
    const table = started();
    windowOpened(table);
    const { deadlineMs } = table.battle.reaction!;
    const hpBefore = hpOf(creatureById(table.battle, HERO)!);
    const back = deadlineMs + BATTLE_RULES.networkGraceMs + 1;
    const out = ok(table.send({ kind: 'sync', heroId: HERO }, back));
    expect(table.battle.reaction).toBeUndefined();
    expect(out.steps).toHaveLength(1);
    expect(hpOf(creatureById(table.battle, HERO)!)).toBeLessThanOrEqual(hpBefore);
    const again = table.send({ kind: 'sync', heroId: HERO }, back);
    expect(again.ok).toBe(false);
  });

  it.skip('plays an overdue enemy turn exactly once after 60 s of silence, with a fresh window', () => {
    const table = started();
    table.playUntil('enemies');
    const startedAt = table.run.now;
    const back = startedAt + 60_000;
    const out = ok(table.send({ kind: 'sync', heroId: HERO }, back));
    expect(out.steps).toHaveLength(1);
    const turns = out.steps[0].events.filter((event) => event.type === 'TURN_STARTED');
    expect(turns.length).toBeLessThanOrEqual(1);
    if (table.battle.reaction) {
      expect(table.battle.reaction.deadlineMs).toBe(back + BATTLE_RULES.blockWindowMs);
    }
    const again = table.send({ kind: 'sync', heroId: HERO }, back);
    expect(again.ok).toBe(false);
  });

  it.skip('does not play an enemy turn before it is due', () => {
    const table = started();
    table.playUntil('enemies');
    const out = table.send({ kind: 'sync', heroId: HERO }, table.run.now + 5_000);
    expect(out.ok).toBe(false);
  });
});

describe('REQ-SRV-BTL-003 hands are the inventory', () => {
  it.skip('moves the item between the hand and the bag in the same step', () => {
    const table = started();
    table.playUntil('heroes');
    table.run.inventory.equip.weapon!.token = {
      ...testItemToken(HERO, 'equip.weapon', 'sword')!,
      attributes: [{ key: 'will', value: 5 }],
    };
    table.run.progress.knowledge.capacity = 55;
    table.run.progress.knowledge.current = 55;
    const out = table.hero({ kind: 'set-hands', right: 'health-potion', left: 'wooden-shield' });
    expect(out.ok ? 'ok' : out.code).toBe('ok');
    const { equip, bag } = table.run.inventory;
    expect(out).toMatchObject({ ok: true, progress: { knowledge: { capacity: 50, current: 50 } } });
    expect(equip.weapon?.key).toBe(HEXOBJECT_KEYS.HEALTH_BOTTLE);
    expect(bag.some((cell) => cell?.key === HEXOBJECT_KEYS.SWORD)).toBe(true);
    expect(table.run.inventory.revision).toBeGreaterThan(0);
  });
});

describe('REQ-SRV-BTL-004 closing the battle', () => {
  function won(table: Table, hpLeft = 4): void {
    const battle = table.battle;
    for (const enemy of participantsOnSide(battle, 'enemies')) setHp(enemy, 0);
    setHp(creatureById(battle, HERO)!, hpLeft);
    battle.outcome = 'victory';
    battle.phase = 'ended';
    table.run = { ...table.run, world: { ...table.run.world, battle } };
  }

  it.skip('REQ-SRV-BTL-004 spends the equipped potion on use and leaves the spare when closing', () => {
    const table = new Table(engaged());
    const { inventory: carried } = table.run;
    carried.bag[1] = mintItem(carried, HEXOBJECT_KEYS.HEALTH_BOTTLE, 1);
    ok(table.send({ kind: 'start', heroId: HERO }));
    table.playUntil('heroes');
    ok(table.hero({ kind: 'set-hands', right: 'health-potion', left: 'wooden-shield' }));
    const used = ok(table.hero({ kind: 'use-item', hand: 'right' }));
    expect(used.events.map(({ type }) => type)).toContain('ITEM_CONSUMED');
    expect(used.inventory.equip.weapon).toBeNull();
    expect(
      used.inventory.bag.filter((cell) => cell?.key === HEXOBJECT_KEYS.HEALTH_BOTTLE),
    ).toHaveLength(1);
    won(table);
    const out = ok(table.send({ kind: 'close', heroId: HERO }));
    expect(findSquad(table.run.world.map, PACK)).toBeNull();
    expect(table.run.world.battle).toBeNull();
    expect(table.run.world.engagement).toBeNull();
    expect(table.run.progress.kills).toBe(2);
    expect(out.inventory).toEqual(used.inventory);
    expect(out.events.map(({ type }) => type)).not.toContain('ITEM_CONSUMED');
    expect(out.tileDiffs.length).toBeGreaterThan(0);
  });

  it.skip('refuses to close a battle that has not ended, and a defeat bumps the attempts', () => {
    const table = started();
    const early = table.send({ kind: 'close', heroId: HERO });
    expect(early.ok).toBe(false);
    const battle = table.battle;
    setHp(creatureById(battle, HERO)!, 0);
    battle.outcome = 'defeat';
    battle.phase = 'ended';
    table.run = { ...table.run, world: { ...table.run.world, battle } };
    ok(table.send({ kind: 'close', heroId: HERO }));
    const squad = findSquad(table.run.world.map, PACK)!;
    expect(squad.squad.creature.attempts).toBe(1);
    expect(table.run.progress.kills).toBe(0);
  });

  it.skip('REQ-HERO-08 carries the same fallen hero straight from the remains hex to camp', () => {
    const table = started();
    const battle = table.battle;
    const game = GameBoards.ofBoard(table.run.world.map);
    const hero = game.tokenById(HERO);
    const fighter = creatureById(battle, HERO)!;
    const at = positionOf(battle, fighter);
    setHp(fighter, 0);
    battle.outcome = 'defeat';
    battle.phase = 'ended';
    const board = game.boardOf(battle.boardId)!;
    expect(tokenAtHex(board, at)).toBe(hero);
    expect(hero?.battleParticipant?.killed).toBe(true);
    expect(presenceOn(table.run.world)).toMatchObject({ mapId: battle.boardId, coordinates: at });
    game.tokenEvents.drain();

    const out = ok(table.send({ kind: 'close', heroId: HERO }));
    const camp = out.respawn?.destination;
    expect(camp?.locationKey).toBe('camping');
    expect(out.respawn?.removed).toEqual(['map-1']);
    expect(out.progress.health.current).toBe(1);
    expect(out.progress.presence?.locationKey).toBe('camping');
    expect(out.events.map((event) => event.type)).toContain('HERO_RESPAWNED');
    expect(game.tokenById(HERO)).toBe(hero);
    expect(game.placedOn(HERO)).toBe(camp?.mapId);
    expect(hero?.battleParticipant).toBeUndefined();
    expect(game.tokenEvents.peek().filter(({ payload }) => payload.tokenId === HERO)).toMatchObject(
      [
        { type: 'TOKEN_REMOVED', payload: { boardId: battle.boardId, layer: 'TOP', at } },
        { type: 'TOKEN_PLACED', payload: { boardId: camp?.mapId, layer: 'ACTOR' } },
        { type: 'TOKEN_STATE_CHANGED', payload: { boardId: camp?.mapId, layer: 'ACTOR' } },
      ],
    );
  });

  it.skip('does not respawn after a victory', () => {
    const table = started();
    won(table);
    const out = ok(table.send({ kind: 'close', heroId: HERO }));
    expect(out.respawn).toBeNull();
    expect(out.progress.health.current).not.toBe(1);
  });
});

describe('REQ-SRV-BTL-005 the map the client gets hides an unscouted squad', () => {
  function squadTile(run: WorldRun) {
    return serializeWorld(run.world).map.tiles.find((tile) => servedTop(tile))!;
  }

  it.skip('keeps the leader and the count, drops the rest, until SCOUT', () => {
    const run = engaged();
    const raw = squadTile(run);
    const seen = servedTop(projectTileForClient(raw, 'UNFOGGED')) as unknown as {
      creature: { squad: { members: string[] } };
    };
    expect(seen.creature.squad.members).toEqual(['skeleton-warrior', 'skeleton-warrior']);
    expect(seen.creature.squad).not.toHaveProperty('loot');
    expect(JSON.stringify(servedTop(raw))).not.toContain('"loot"');
  });

  it.skip('hides it in the diffs and in the whole world as well, and shows it once scouted', () => {
    const run = engaged();
    const before = snapshotTiles(run.world.map);
    const found = findSquad(run.world.map, PACK)!;
    found.squad.creature.scouted = true;
    const diffs = diffTiles(before, run.world.map);
    expect(JSON.stringify(projectDiffsForClient(diffs, 'UNFOGGED'))).toContain('"scouted":true');
    const hidden = engaged();
    const world = projectWorldForClient(serializeWorld(hidden.world), 'PLAYER');
    expect(JSON.stringify(world.map.tiles)).not.toContain('"scouted":true');
    expect(world.battle).toBeNull();
  });
});

it.skip('REQ-SAVE-16 refuses to recreate a missing battle token secret', () => {
  const { run } = started('seed-old');
  const raw = serializeWorld(run.world);
  const old = { ...raw, battle: { ...raw.battle, tokenSecret: undefined } };
  expect(() => deserializeWorld(old, 0, testGame())).toThrow('tokenSecret');
});
