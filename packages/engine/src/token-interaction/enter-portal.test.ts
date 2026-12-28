import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { putObject, runOf } from '../chests/chest-test-setup';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import { contentKey } from '../content/content-keys';
import type * as ContentMap from '../content/content-map';
import { EDimension } from '../dimensions/dimensions';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState, mintItem } from '../inventory/inventory-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { LOCATION_DIMENSIONS } from '../registry/location-key';
import { transitionContractOf } from '../map/transition-contract-of';
import { hydrateToken } from '../world/hydrate-token';
import { savedTokenSchema } from '../world/token-state';
import { getHexNeighbors, hexDistance } from '../utils/hex-utils';
import { canEnter, HERO_ARRIVAL } from '../world/cell-entry';
import { projectWorldForClient, projectWorldSnapshot } from '../world/client-projection';
import { AMBUSH } from '../world/engagement-test-setup';
import { PORTAL_KINDS } from '../world/enabled-token-kinds';
import { exploreCells, hideCells, isExplored } from '../world/exploration-test-setup';
import { GameBoards } from '../world/game-boards';
import { coverTestToken, testGameOfKinds } from '../world/game-boards-test-setup';
import { heroCellOf } from '../world/hero-presence';
import { createServerWorldWithoutHero, teleportHero } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import type { ServerWorld } from '../world/server-world';
import { boardCellsWithTokens, tokenIdOn } from '../world/token-commands';
import { withTokensLaidOut } from '../world/token-layout';
import { travelWorld } from '../world/travel';
import type { TravelArrival, TravelOutcome, TravelRun } from '../world/travel-types';
import { interact } from './interact';

vi.mock('../content/content-map', async (importOriginal) => {
  const { CONTENT, ...rest } = await importOriginal<typeof ContentMap>();
  const testPortal = { ...CONTENT['homeland-gate'], hexobjectKey: 'test-portal' };
  const paid = {
    ...testPortal,
    hexobjectKey: 'paid-portal',
    actions: { ENTER: { label: 'Enter', willCost: 3 } },
  };
  const keyed = {
    ...testPortal,
    hexobjectKey: 'keyed-portal',
    actions: { ENTER: { label: 'Enter', requiredTool: 'axe' } },
  };
  return {
    ...rest,
    CONTENT: {
      ...CONTENT,
      'test-portal': testPortal,
      'paid-portal': paid,
      'keyed-portal': keyed,
    },
  };
});

const HERO = 'hero-1';
const TEST_PORTALS = ['test-portal', 'paid-portal', 'keyed-portal'];
const HANDS = [`${HERO}:hand:weapon`, `${HERO}:hand:shield`] as const;
const CAMP_PORTAL = { columnIndex: 7, rowIndex: 4 };
const SILESIA_PORTAL = { columnIndex: 9, rowIndex: 5 };
const BESIDE_SILESIA_PORTAL = { columnIndex: 8, rowIndex: 5 };
const CAVE_ENTRANCE = { columnIndex: 10, rowIndex: 3 };

let game: GameBoards;
let camp: ServerWorld;
let silesia: ServerWorld;

function boardWithPortal(key: 'camping' | 'silesia', portal: IHexCoordinates): ServerWorld {
  const world = createServerWorldWithoutHero(key, key, 'seed', HERO, NO_GEAR, game);
  exploreCells(world.map, portal);
  return withTokensLaidOut(world, 'DRAWN');
}

beforeEach(() => {
  game = testGameOfKinds('hero', ...PORTAL_KINDS, 'mountain', ...TEST_PORTALS.map(contentKey));
  camp = boardWithPortal('camping', CAMP_PORTAL);
  silesia = boardWithPortal('silesia', SILESIA_PORTAL);
  teleportHero(silesia, BESIDE_SILESIA_PORTAL);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function travelRun(world: ServerWorld): TravelRun {
  const boards = [camp, silesia];
  return {
    ...runOf(world),
    game,
    loadStored: (key) => boards.find(({ locationKey }) => locationKey === key) ?? null,
    loadById: () => null,
    create: () => {
      throw new Error('no new board in this test');
    },
  };
}

function enter(run: TravelRun, portal: IHexCoordinates, toolId: string = HANDS[0]): TravelOutcome {
  const { map } = run.world;
  const targetId = tokenIdOn(map, { coordinates: portal }) ?? 'missing';
  const action = EHexActionType.ENTER;
  return interact(run, { toolId, targetId, action });
}

function arrived(outcome: TravelOutcome): TravelArrival {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome;
}

function removePortal({ map }: ServerWorld, portal: IHexCoordinates): void {
  game.croupier.removeToken(map, tokenIdOn(map, { coordinates: portal })!);
}

function wallIn(world: ServerWorld, portal: IHexCoordinates): void {
  for (const at of getHexNeighbors(portal))
    if (world.map.tileAt(at)) putObject(world, at, 'mountain');
}

function inventoryWith(...slots: ('weapon' | 'shield')[]) {
  const inventory = emptyInventoryState(HERO);
  for (const slot of slots) inventory.equip[slot] = mintItem(inventory, 'axe', 1);
  return inventory;
}

function refusal(outcome: TravelOutcome): string | null {
  return outcome.ok ? null : outcome.code;
}

describe('REQ-GATE-010 ENTER works beside the portal', () => {
  it('REQ-GATE-010 from every free neighbour cell', () => {
    const board = boardCellsWithTokens(silesia.map);
    const free = getHexNeighbors(SILESIA_PORTAL).filter((at) =>
      canEnter(silesia.map.tileAt(at), HERO_ARRIVAL, board),
    );

    const landed = free.map((at) => {
      teleportHero(silesia, at);
      return enter(travelRun(silesia), SILESIA_PORTAL).ok;
    });

    expect(landed).toEqual([true, true, true, true, true, true]);
  });

  it('REQ-GATE-010 two cells away is refused', () => {
    teleportHero(silesia, { columnIndex: 7, rowIndex: 5 });

    expect(refusal(enter(travelRun(silesia), SILESIA_PORTAL))).toBe('NOT_ADJACENT');
  });

  it('REQ-GATE-010 a missing portal and a portal under fog give one answer', () => {
    const run = travelRun(silesia);
    hideCells(silesia.map, SILESIA_PORTAL);
    const hidden = enter(run, SILESIA_PORTAL);
    exploreCells(silesia.map, SILESIA_PORTAL);
    removePortal(silesia, SILESIA_PORTAL);

    const missing = enter(run, SILESIA_PORTAL);

    expect(refusal(hidden)).toBe('HIDDEN');
    expect(missing).toEqual(hidden);
  });
});

describe('REQ-GATE-010 the portal is closed to the hero', () => {
  it('REQ-GATE-010 an open battle is refused', () => {
    silesia.engagement = AMBUSH;

    expect(refusal(enter(travelRun(silesia), SILESIA_PORTAL))).toBe('BATTLE_OPEN');
  });

  it('REQ-GATE-010 a concealed portal is refused like a missing one', () => {
    const { map } = silesia;
    const targetId = 'concealed-portal';
    removePortal(silesia, SILESIA_PORTAL);
    const portal = HexObjectFactory.create(targetId, 'camping-entrance');
    coverTestToken(map, map.tileAt(SILESIA_PORTAL)!, portal);
    const interaction = { toolId: HANDS[0], targetId, action: EHexActionType.ENTER } as const;

    const outcome = interact(travelRun(silesia), interaction);

    expect(refusal(outcome)).toBe('HIDDEN');
  });

  it('REQ-GATE-010 a portal to a closed dimension is refused', () => {
    vi.spyOn(LOCATION_DIMENSIONS, 'camping', 'get').mockReturnValue(EDimension.UNDERWORLD);

    expect(refusal(enter(travelRun(silesia), SILESIA_PORTAL))).toBe('DIMENSION_RELATION_FORBIDDEN');
  });
});

describe('REQ-GATE-011 the tool lies on top of a hand slot', () => {
  it.each(HANDS)('REQ-GATE-011 the free %s enters', (toolId) => {
    expect(enter(travelRun(silesia), SILESIA_PORTAL, toolId).ok).toBe(true);
  });

  it('REQ-GATE-011 one free hand is enough', () => {
    const run = { ...travelRun(silesia), inventory: inventoryWith('weapon') };

    expect(enter(run, SILESIA_PORTAL, HANDS[1]).ok).toBe(true);
  });

  it.each(HANDS)('REQ-GATE-011 with both hands covered %s is refused', (toolId) => {
    const run = { ...travelRun(silesia), inventory: inventoryWith('weapon', 'shield') };

    expect(refusal(enter(run, SILESIA_PORTAL, toolId))).toBe('INVALID_ACTION');
  });

  it('REQ-GATE-011 the item in a slot cannot enter', () => {
    const inventory = inventoryWith('weapon');
    const run = { ...travelRun(silesia), inventory };

    const outcome = enter(run, SILESIA_PORTAL, inventory.equip.weapon!.id);

    expect(refusal(outcome)).toBe('INVALID_ACTION');
  });

  it('REQ-GATE-011 a hand of another hero is refused', () => {
    expect(refusal(enter(travelRun(silesia), SILESIA_PORTAL, 'hero-2:hand:weapon'))).toBe(
      'INVALID_ACTION',
    );
  });
});

describe('REQ-GATE-015 the snapshot carries the options of each token', () => {
  const optionsOfPortal = (handItems = emptyInventoryState(HERO).equip) =>
    projectWorldSnapshot(silesia, 'PLAYER', [], handItems).tokens.find(
      ({ kind }) => kind === 'camping-entrance',
    )?.options;

  it('REQ-GATE-015 a visible portal offers ENTER to both free hands', () => {
    expect(optionsOfPortal()).toEqual(HANDS.map((toolId) => ({ toolId, action: 'ENTER' })));
  });

  it('REQ-GATE-015 a covered hand gets no option', () => {
    expect(optionsOfPortal(inventoryWith('weapon').equip)).toEqual([
      { toolId: HANDS[1], action: 'ENTER' },
    ]);
  });

  it('REQ-GATE-012 the hero token has empty options', () => {
    const { tokens } = projectWorldSnapshot(silesia, 'PLAYER', []);

    expect(tokens.find(({ kind }) => kind === 'hero')?.options).toEqual([]);
  });
});

describe('REQ-GATE-020 the hero goes through the portals and back', () => {
  it('REQ-GATE-020 silesia, camp, silesia keeps one hero token on one board', () => {
    const hero = game.tokenById(HERO);

    const there = arrived(enter(travelRun(silesia), SILESIA_PORTAL));
    const boardThere = game.placedOn(HERO);
    const back = arrived(enter(travelRun(there.destination), CAMP_PORTAL));

    expect(boardThere).toBe(camp.map.id);
    expect(back.destination).toBe(silesia);
    expect(game.placedOn(HERO)).toBe(silesia.map.id);
    expect(game.tokenById(HERO)).toBe(hero);
    expect(heroCellOf(camp)).toBeNull();
  });

  it('REQ-GATE-033 a portal type that only test data knows takes the hero across', () => {
    removePortal(camp, CAMP_PORTAL);
    putObject(camp, CAMP_PORTAL, contentKey('test-portal'));
    teleportHero(camp, { columnIndex: 7, rowIndex: 5 });

    const { destination } = arrived(enter(travelRun(camp), CAMP_PORTAL));

    expect(destination).toBe(silesia);
    expect(game.placedOn(HERO)).toBe(silesia.map.id);
  });

  it('REQ-GATE-020 the old gate command does not enter the portal', () => {
    const outcome = travelWorld(travelRun(silesia), { kind: 'gate', coordinates: SILESIA_PORTAL });

    expect(refusal(outcome)).toBe('NOT_A_GATE');
  });

  it.each([0, 1, 2, 3, 4, 5, 6, 7])(
    'REQ-GATE-021 after %i steps the hero stands beside the portal back',
    (steps) => {
      const run = travelRun(silesia);
      run.progress.steps = steps;

      const { destination } = arrived(enter(run, SILESIA_PORTAL));

      expect(hexDistance(heroCellOf(destination)!, CAMP_PORTAL)).toBe(1);
    },
  );

  it('REQ-GATE-027 the neighbours of the hero are revealed and the portal back is served', () => {
    hideCells(silesia.map, SILESIA_PORTAL);
    teleportHero(camp, { columnIndex: 7, rowIndex: 5 });

    const { destination } = arrived(enter(travelRun(camp), CAMP_PORTAL));

    const around = getHexNeighbors(heroCellOf(destination)!);
    expect(around.every((at) => isExplored(destination.map, at))).toBe(true);
    expect(projectWorldForClient(destination, 'PLAYER').tokens).toContainEqual(
      expect.objectContaining({ kind: 'camping-entrance', coordinates: SILESIA_PORTAL }),
    );
  });
});

describe('REQ-GATE-052 every gate keeps the price and the tool of its content', () => {
  function campBeside(kind: string): TravelRun {
    removePortal(camp, CAMP_PORTAL);
    putObject(camp, CAMP_PORTAL, contentKey(kind));
    teleportHero(camp, { columnIndex: 7, rowIndex: 5 });
    return travelRun(camp);
  }

  it('REQ-GATE-052 a gate with a price takes it once', () => {
    const run = campBeside('paid-portal');
    run.progress.knowledge.current = 5;

    const { progress, events } = arrived(enter(run, CAMP_PORTAL));

    expect(progress.knowledge.current).toBe(2);
    expect(events.filter(({ type }) => type === 'WILL_SPENT')).toMatchObject([
      { payload: { amount: 3, balanceAfter: 2 } },
    ]);
    expect(run.progress.knowledge.current).toBe(5);
  });

  it('REQ-GATE-052 too little Will is refused and moves nobody', () => {
    const run = campBeside('paid-portal');
    run.progress.knowledge.current = 2;

    expect(refusal(enter(run, CAMP_PORTAL))).toBe('INSUFFICIENT_WILL');
    expect(run.progress.knowledge.current).toBe(2);
    expect(game.placedOn(HERO)).toBe(camp.map.id);
  });

  it('REQ-GATE-052 a gate that needs another tool offers the hand nothing and refuses it', () => {
    const run = campBeside('keyed-portal');
    const { tokens } = projectWorldSnapshot(camp, 'PLAYER', []);

    expect(tokens.find(({ kind }) => kind === 'keyed-portal')?.options).toEqual([]);
    expect(refusal(enter(run, CAMP_PORTAL))).toBe('INVALID_ACTION');
  });
});

describe('REQ-GATE-054 a placed gate keeps its own target', () => {
  const overrides = { transitionBoard: 'silesia-north', transitionCrossesDimension: true };
  const targetOf = (token: THexobject) => transitionContractOf(token);

  it('REQ-GATE-054 the target survives the factory, a save and a load', () => {
    const placed = HexObjectFactory.create('gate:1', 'homeland-gate', overrides);
    const loaded = hydrateToken(savedTokenSchema.parse(JSON.parse(JSON.stringify(placed))));

    for (const token of [placed, loaded])
      expect(targetOf(token)).toMatchObject({
        to: { source: 'BOARD', board: 'silesia-north' },
        crossesDimension: true,
      });
    expect(targetOf(HexObjectFactory.create('gate:2', 'homeland-gate'))).toMatchObject({
      to: { board: 'silesia' },
    });
  });

  it('REQ-GATE-054 the hero arrives on the board of the placed gate', () => {
    const north = createServerWorldWithoutHero(
      'silesia-north',
      'north',
      'seed',
      HERO,
      NO_GEAR,
      game,
    );
    const back = { columnIndex: 8, rowIndex: 8 };
    const place = (world: ServerWorld, at: IHexCoordinates, token: THexobject) =>
      game.croupier.restoreToken(world.map, at, token);
    place(north, back, HexObjectFactory.create('gate:back', 'camping-entrance'));
    removePortal(camp, CAMP_PORTAL);
    place(camp, CAMP_PORTAL, HexObjectFactory.create('gate:out', 'homeland-gate', overrides));
    teleportHero(camp, { columnIndex: 7, rowIndex: 5 });
    const run = travelRun(camp);
    const loadStored: TravelRun['loadStored'] = (key) =>
      key === 'silesia-north' ? north : run.loadStored(key);

    const { destination } = arrived(enter({ ...run, loadStored }, CAMP_PORTAL));

    expect(destination).toBe(north);
    expect(hexDistance(heroCellOf(north)!, back)).toBe(1);
  });
});

describe('REQ-GATE-025 the target board must have a place to arrive', () => {
  it('REQ-GATE-025 no portal back is refused', () => {
    removePortal(camp, CAMP_PORTAL);

    expect(refusal(enter(travelRun(silesia), SILESIA_PORTAL))).toBe('NO_PORTAL_BACK');
  });

  it('REQ-GATE-025 no free cell beside the portal back is refused', () => {
    wallIn(camp, CAMP_PORTAL);

    expect(refusal(enter(travelRun(silesia), SILESIA_PORTAL))).toBe('NO_ARRIVAL');
  });

  it('REQ-GATE-025 a refused crossing leaves the hero and the progress as they were', () => {
    removePortal(camp, CAMP_PORTAL);
    const run = travelRun(silesia);
    const before = structuredClone(run.progress);

    enter(run, SILESIA_PORTAL);

    expect(heroCellOf(silesia)).toEqual(BESIDE_SILESIA_PORTAL);
    expect(run.progress).toEqual(before);
  });
});

describe('REQ-CAVE-002 a free hand enters the cave entrance', () => {
  const optionsOfEntrance = (...covered: ('weapon' | 'shield')[]) => {
    exploreCells(silesia.map, CAVE_ENTRANCE);
    const { equip } = inventoryWith(...covered);
    const { tokens } = projectWorldSnapshot(silesia, 'PLAYER', [], equip);
    return tokens.find(({ kind }) => kind === 'cave-entrance')?.options;
  };

  it('REQ-CAVE-002 both free hands get ENTER', () => {
    expect(optionsOfEntrance()).toEqual(HANDS.map((toolId) => ({ toolId, action: 'ENTER' })));
  });

  it('REQ-CAVE-002 with both hands covered nothing is offered', () => {
    expect(optionsOfEntrance('weapon', 'shield')).toEqual([]);
  });
});
