import { describe, expect, it } from 'vitest';
import { mintItem, emptyInventoryState } from '../inventory/inventory-state';
import { freeNeighbour, runOf, putObject, snapshotOf } from '../chests/chest-test-setup';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { EHexActionType } from '../enums/hex-action-type';
import { productionGame } from '../world/game-boards-test-setup';
import { createServerWorldWithoutHero, teleportHero } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { tokenCellOf, tokenIdOn } from '../world/token-commands';
import { withTokensLaidOut } from '../world/token-layout';
import { heroCellOf } from '../world/hero-presence';
import { getHexNeighbors, hexDistance } from '../utils/hex-utils';
import { projectWorldSnapshot } from '../world/client-projection';
import { interact } from '../token-interaction/interact';
import { portalPlaces } from './options';
import { expireHeroPortal, openHeroPortal } from './interaction';

function setup() {
  const game = productionGame();
  const heroId = 'hero-1';
  const camp = withTokensLaidOut(
    createServerWorldWithoutHero('camping', 'camp', 'seed', heroId, NO_GEAR, game),
    'DRAWN',
  );
  const world = withTokensLaidOut(
    createServerWorldWithoutHero('silesia', 'origin', 'seed', heroId, NO_GEAR, game),
    'DRAWN',
  );
  const at = { columnIndex: 9, rowIndex: 6 };
  teleportHero(world, at);
  const cell = freeNeighbour(world, at);
  const inventory = emptyInventoryState(heroId);
  const stack = mintItem(inventory, 'hero-portal', 10);
  inventory.equip.weapon = stack;
  const run = {
    ...runOf(world, { inventory }),
    game,
    loadStored: (key: string) => (key === camp.locationKey ? camp : world),
    loadById: (id: string) => (id === camp.map.id ? camp : world),
    create: () => {
      throw new Error('UNEXPECTED_BOARD');
    },
  };
  run.progress.teleport = true;
  run.progress.knowledge.current = 30;
  const open = () => openHeroPortal(run, { action: 'USE', toolId: stack.id, at: cell });
  const hand = heroId + ':hand:shield';
  return { run, open, hand, world, camp, cell };
}

describe('hero portal integrity', () => {
  it('REQ-RETURN-026 a refused second placement leaves no token, event, charge or spent id', () => {
    const { run, open, world, camp } = setup();
    const { croupier, tokenEvents } = run.game;
    const serial = croupier.nextTokenSerial;
    const blocker = HexObjectFactory.create(`play:t${serial + 1}`, 'boulder');
    expect(croupier.restoreToken(camp.map, { columnIndex: 8, rowIndex: 7 }, blocker).kind).toBe(
      'PLACED',
    );
    tokenEvents.drain();
    const before = [
      snapshotOf(world),
      snapshotOf(camp),
      structuredClone(run.progress),
      structuredClone(run.inventory),
    ];
    expect(open()).toMatchObject({ ok: false, events: [] });
    expect([snapshotOf(world), snapshotOf(camp), run.progress, run.inventory]).toEqual(before);
    expect(croupier.nextTokenSerial).toBe(serial);
    expect(tokenEvents.peek()).toEqual([]);
  });

  it.each(['missing token', 'missing board', 'foreign token', 'both missing'])(
    'REQ-RETURN-027 expiry clears the pair with %s and permits another opening',
    (damage) => {
      const { run, open, camp, world } = setup();
      const first = open();
      if (!first.ok) throw new Error(first.code);
      const pair = first.progress.heroPortal!;
      const { croupier } = run.game;
      const at = tokenCellOf(camp.map, pair.camp.tokenId)!.coordinates;
      croupier.removeToken(camp.map, pair.camp.tokenId);
      if (damage === 'both missing') croupier.removeToken(world.map, pair.origin.tokenId);
      if (damage === 'foreign token')
        croupier.restoreToken(camp.map, at, HexObjectFactory.create(pair.camp.tokenId, 'boulder'));
      const expired = expireHeroPortal(
        {
          ...run,
          ...first,
          now: pair.expiresAt,
          loadById: damage === 'missing board' ? () => null : run.loadById,
        },
        pair.origin.tokenId,
      );
      if (!expired.ok) throw new Error(expired.code);
      expect(expired.progress.heroPortal).toBeUndefined();
      expect(expired.events.map(({ type }) => type)).toEqual(['HERO_PORTALS_REMOVED']);
      expect(expired.inventory).toEqual(first.inventory);
      expect(expired.progress.knowledge).toEqual(first.progress.knowledge);
      expect(tokenCellOf(world.map, pair.origin.tokenId)).toBeNull();
      if (damage === 'foreign token')
        expect(run.game.tokenById(pair.camp.tokenId)?.hexobjectKey).toBe('boulder');
      run.progress = expired.progress;
      run.inventory = expired.inventory;
      expect(open().ok).toBe(true);
    },
  );
});

describe('return portal placement and options', () => {
  it('REQ-RETURN-022 expires both endpoints five minutes after opening, even in camp', () => {
    const { run, open, hand, world, camp } = setup();
    const first = open();
    if (!first.ok) throw new Error(first.code);
    const pair = first.progress.heroPortal!;
    expect(pair.expiresAt).toBe(run.now + 300_000);
    const arrived = interact(
      { ...run, ...first, now: pair.expiresAt - 1 },
      { toolId: hand, targetId: pair.origin.tokenId, action: EHexActionType.ENTER },
    );
    if (!arrived.ok) throw new Error(arrived.code);
    const inCamp = { ...run, ...arrived, world: camp, now: pair.expiresAt };
    expect(expireHeroPortal({ ...inCamp, now: pair.expiresAt - 1 }, pair.origin.tokenId).ok).toBe(
      false,
    );
    expect(expireHeroPortal(inCamp, 'old-pair').ok).toBe(false);
    expect(
      interact(inCamp, {
        toolId: hand,
        targetId: pair.camp.tokenId,
        action: EHexActionType.ENTER,
      }),
    ).toMatchObject({ ok: false, code: 'PORTAL_EXPIRED' });
    const expired = expireHeroPortal(inCamp, pair.origin.tokenId);
    if (!expired.ok) throw new Error(expired.code);
    expect(expired.progress.heroPortal).toBeUndefined();
    expect(expired.progress.presence).toEqual(arrived.progress.presence);
    expect(tokenCellOf(world.map, pair.origin.tokenId)).toBeNull();
    expect(tokenCellOf(camp.map, pair.camp.tokenId)).toBeNull();
  });

  it('REQ-RETURN-020 entering a cave also clears the camp endpoint', () => {
    const { run, open, hand, world, camp } = setup();
    const first = open();
    if (!first.ok) throw new Error(first.code);
    const { origin, camp: endpoint } = first.progress.heroPortal!;
    teleportHero(world, { columnIndex: 11, rowIndex: 3 });
    const trip = interact(
      { ...run, ...first },
      { toolId: hand, targetId: 'origin:10:3', action: EHexActionType.ENTER },
    );
    if (!trip.ok) throw new Error(trip.code);
    expect(trip.departed).toBe(world);
    expect(trip.destination).not.toBe(camp);
    const removed = run.game.tokenEvents.peek().filter(({ type }) => type === 'TOKEN_REMOVED');
    expect(removed.map(({ payload }) => payload.tokenId)).toEqual(
      expect.arrayContaining([origin.tokenId, endpoint.tokenId]),
    );
    expect(tokenCellOf(world.map, origin.tokenId)).toBeNull();
    expect(tokenCellOf(camp.map, endpoint.tokenId)).toBeNull();
  });

  it('REQ-RETURN-018 skips an isolated camp hex even when it is vacant', () => {
    const { camp, open } = setup();
    const spot = { columnIndex: 8, rowIndex: 7 };
    const neighbours = getHexNeighbors(spot);
    for (const cell of camp.map.cells) {
      if (
        neighbours.some((at) => hexDistance(at, cell.coordinates) === 0) &&
        !tokenIdOn(camp.map, cell)
      )
        putObject(camp, cell.coordinates, 'boulder');
    }
    const result = open();
    if (!result.ok) throw new Error(result.code);
    const at = tokenCellOf(camp.map, result.progress.heroPortal!.camp.tokenId)!.coordinates;
    expect(hexDistance(spot, at)).toBeGreaterThan(1);
  });

  it('REQ-RETURN-019 offers actions only for an endpoint linked on this board', () => {
    const { open, world, hand } = setup();
    const result = open();
    if (!result.ok) throw new Error(result.code);
    const { origin } = result.progress.heroPortal!;
    const options = (progress: typeof result.progress) =>
      projectWorldSnapshot(world, 'PLAYER', [], result.inventory.equip, progress).tokens.find(
        ({ id }) => id === origin.tokenId,
      )!.options;
    expect(options(result.progress)).toEqual([{ toolId: hand, action: EHexActionType.ENTER }]);
    expect(options({ ...result.progress, heroPortal: undefined })).toEqual([]);
  });
});

describe('return portals', () => {
  it('REQ-RETURN-012 offers the equipped scroll its free places around the hero', () => {
    const { run, world, cell } = setup();
    const toolId = run.inventory.equip.weapon!.id;
    const uses = () =>
      projectWorldSnapshot(world, 'PLAYER', [], run.inventory.equip, run.progress).toolUses;
    const placesOf = () => uses()?.flatMap((use) => ('places' in use ? use.places : []));
    expect(uses()).toMatchObject([{ toolId }]);
    expect(placesOf()).toContainEqual(cell);
    putObject(world, cell, 'boulder');
    expect(placesOf()).not.toContainEqual(cell);
    run.inventory.equip.weapon = null;
    expect(uses()).toBeUndefined();
  });

  it('REQ-RETURN-003 opens both endpoints and charges the equipped stack once', () => {
    const { open, world, camp, cell } = setup();
    const result = open();
    if (!result.ok) throw new Error(result.code);
    const pair = result.progress.heroPortal!;
    expect(result.progress.knowledge.current).toBe(20);
    expect(result.inventory.equip.weapon?.amount).toBe(9);
    expect(tokenCellOf(world.map, pair.origin.tokenId)?.coordinates).toEqual(cell);
    expect(tokenCellOf(camp.map, pair.camp.tokenId)?.coordinates).toEqual({
      columnIndex: 8,
      rowIndex: 7,
    });
  });

  it('REQ-RETURN-004 refuses a second pair without charge', () => {
    const { run, open } = setup();
    const first = open();
    if (!first.ok) throw new Error(first.code);
    run.progress = first.progress;
    expect(open()).toMatchObject({ ok: false, code: 'PORTAL_ALREADY_OPEN' });
  });

  it('REQ-RETURN-005 keeps the pair in camp and removes both endpoints on return', () => {
    const { run, open, hand, world, camp, cell } = setup();
    const first = open();
    if (!first.ok) throw new Error(first.code);
    const pair = first.progress.heroPortal!;
    const arrived = interact(
      { ...run, ...first },
      { toolId: hand, targetId: pair.origin.tokenId, action: EHexActionType.ENTER },
    );
    if (!arrived.ok) throw new Error(arrived.code);
    expect(arrived.progress.heroPortal).toEqual(pair);
    const returned = interact(
      { ...run, ...arrived, world: camp },
      { toolId: hand, targetId: pair.camp.tokenId, action: EHexActionType.ENTER },
    );
    if (!returned.ok) throw new Error(returned.code);
    expect(hexDistance(heroCellOf(world)!, cell)).toBe(1);
    expect(returned.progress.heroPortal).toBeUndefined();
    expect(tokenCellOf(world.map, pair.origin.tokenId)).toBeNull();
    expect(tokenCellOf(camp.map, pair.camp.tokenId)).toBeNull();
    expect(returned.progress.knowledge.current).toBe(20);
  });

  it('REQ-RETURN-009 the camp endpoint offers only entry to a free hand', () => {
    const { open, run, hand, camp } = setup();
    const first = open();
    if (!first.ok) throw new Error(first.code);
    const pair = first.progress.heroPortal!;
    const arrived = interact(
      { ...run, ...first },
      { toolId: hand, targetId: pair.origin.tokenId, action: EHexActionType.ENTER },
    );
    if (!arrived.ok) throw new Error(arrived.code);
    const snapshot = projectWorldSnapshot(
      camp,
      'PLAYER',
      [],
      arrived.inventory.equip,
      arrived.progress,
    );
    const endpoint = snapshot.tokens.find(({ id }) => id === pair.camp.tokenId);
    expect(endpoint?.options).toEqual([{ toolId: hand, action: EHexActionType.ENTER }]);
  });

  it('REQ-RETURN-010 refuses a blocked cell without spending the scroll or Will', () => {
    const { open, run, world, cell } = setup();
    putObject(world, cell, 'boulder');
    expect(open()).toMatchObject({ ok: false, code: 'NO_PORTAL_SPACE' });
    expect(run.inventory.equip.weapon?.amount).toBe(10);
    expect(run.progress.knowledge.current).toBe(30);
  });

  it('REQ-RETURN-014 leaving camp through the gate removes both endpoints', () => {
    const { open, run, hand, world, camp } = setup();
    const first = open();
    if (!first.ok) throw new Error(first.code);
    const pair = first.progress.heroPortal!;
    const arrived = interact(
      { ...run, ...first },
      { toolId: hand, targetId: pair.origin.tokenId, action: EHexActionType.ENTER },
    );
    if (!arrived.ok) throw new Error(arrived.code);
    teleportHero(camp, { columnIndex: 7, rowIndex: 5 });
    const gate = interact(
      { ...run, ...arrived, world: camp },
      { toolId: hand, targetId: 'camp:7:4', action: EHexActionType.ENTER },
    );
    if (!gate.ok) throw new Error(gate.code);
    expect(gate.progress.heroPortal).toBeUndefined();
    expect(tokenCellOf(camp.map, pair.camp.tokenId)).toBeNull();
    expect(tokenCellOf(world.map, pair.origin.tokenId)).toBeNull();
  });

  it('REQ-RETURN-006 finds the nearest free cell when the camp spot is occupied', () => {
    const { camp, open } = setup();
    const spot = { columnIndex: 8, rowIndex: 7 };
    putObject(camp, spot, 'boulder');
    const result = open();
    if (!result.ok) throw new Error(result.code);
    const at = tokenCellOf(camp.map, result.progress.heroPortal!.camp.tokenId)!.coordinates;
    expect(hexDistance(at, spot)).toBe(1);
  });
});

describe('the scroll says why it does not open', () => {
  it('REQ-RETURN-032 only the scroll in a hand opens the portal', () => {
    const { run, cell } = setup();
    const sword = mintItem(run.inventory, 'sword', 1);
    run.inventory.equip.shield = sword;
    const use = (toolId: string) => openHeroPortal(run, { action: 'USE', toolId, at: cell });

    expect(use(sword.id)).toMatchObject({ ok: false, code: 'NO_SCROLL' });
    expect(use('no-such-item')).toMatchObject({ ok: false, code: 'NO_SCROLL' });
    expect(use(run.inventory.equip.weapon!.id).ok).toBe(true);
  });

  it.each(['PORTAL_IN_CAMP', 'PORTAL_ALREADY_OPEN', 'NO_PORTAL_SPACE'])(
    'REQ-RETURN-033 the snapshot and the command give the same reason %s',
    (code) => {
      const { run, open, world, camp, cell } = setup();
      const opened = code === 'PORTAL_ALREADY_OPEN' ? open() : null;
      if (opened?.ok)
        Object.assign(run, { progress: opened.progress, inventory: opened.inventory });
      if (code === 'PORTAL_IN_CAMP') {
        run.world = camp;
        teleportHero(camp, { columnIndex: 7, rowIndex: 5 });
      }
      if (code === 'NO_PORTAL_SPACE')
        for (const at of getHexNeighbors(heroCellOf(world)!)) {
          const tile = world.map.tileAt(at);
          if (tile && !tokenIdOn(world.map, tile)) putObject(world, at, 'boulder');
        }
      const toolId = run.inventory.equip.weapon!.id;
      const shown = projectWorldSnapshot(
        run.world,
        'PLAYER',
        [],
        run.inventory.equip,
        run.progress,
      );

      expect(shown.toolUses).toEqual([{ toolId, refusal: code }]);
      expect(openHeroPortal(run, { action: 'USE', toolId, at: cell })).toMatchObject({ code });
    },
  );
});

describe('REQ-RETURN-037 only a hero who can teleport uses the hero portal', () => {
  it('REQ-RETURN-037 the scroll gets its places, and USE is refused without a charge', () => {
    const { run, open, cell } = setup();
    run.progress.teleport = false;
    const { inventory, progress, world } = run;
    const before = structuredClone([inventory, progress]);

    const shown = projectWorldSnapshot(world, 'PLAYER', [], inventory.equip, progress);

    expect(shown.toolUses).toEqual([
      { toolId: inventory.equip.weapon!.id, places: portalPlaces(world) },
    ]);
    expect(portalPlaces(world)).toContainEqual(cell);
    expect(open()).toMatchObject({ ok: false, code: 'TELEPORT_LOCKED', events: [] });
    expect([inventory, progress]).toEqual(before);
  });

  it('REQ-RETURN-037 the learned skill opens the portal without the dev switch', () => {
    const { run, open } = setup();
    run.progress.teleport = false;
    run.progress.knowledge.skills = { a_crest: 1, a_teleport: 1 };

    expect(open().ok).toBe(true);
  });

  it('REQ-RETURN-037 an open disc refuses a hero who lost the skill', () => {
    const { run, open, hand } = setup();
    const opened = open();
    if (!opened.ok) throw new Error(opened.code);
    const progress = { ...opened.progress, teleport: false };
    const targetId = progress.heroPortal!.origin.tokenId;

    const outcome = interact(
      { ...run, ...opened, progress },
      { toolId: hand, targetId, action: EHexActionType.ENTER },
    );

    expect(outcome).toMatchObject({ ok: false, code: 'TELEPORT_LOCKED' });
  });
});
