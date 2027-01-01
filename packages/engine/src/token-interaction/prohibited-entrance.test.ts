import { describe, expect, it } from 'vitest';
import { getMeta } from '../content/content-accessors';
import { CONTENT } from '../content/content-map';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { transitionContractOf } from '../map/transition-contract-of';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { LOCATION_KEYS, type LocationKey } from '../registry/location-key';
import { toolsOf } from '../tools/hero-tools';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { shows } from '../world/back-pool-test-setup';
import { canEnter, HERO_ARRIVAL } from '../world/cell-entry';
import { revealedTokensOf } from '../world/client-projection';
import { HERO, idsAt } from '../world/drawn-token-test-setup';
import { PORTAL_KINDS } from '../world/enabled-token-kinds';
import { exploreCells } from '../world/exploration-test-setup';
import { teleportHero } from '../world/hero-presence-test-setup';
import { resolveTransition } from '../world/resolve-transition';
import type { ServerWorld } from '../world/server-world';
import { boardCellsWithTokens, tokenCellOf, tokenOnBoard } from '../world/token-commands';
import type { TravelRun } from '../world/travel-types';
import { SCHEME, stateOf, travelRun } from './back-face-test-setup';
import { after, applied, expectRefused, willOf } from './harvest-play-test-setup';
import { harvest, offeredTo, servedTo, toolRun } from './harvest-test-setup';
import { interact } from './interact';
import { interactionOptions, slotTokensOf } from './interaction-options';
import { bareHanded, seedShowing } from './production-harvest-test-setup';
import { arrived, exitOf, goHome, goInside, minedCave } from './secret-cave-test-setup';

const { ENTER, MINE } = EHexActionType;
const HANDS = toolsOf(HERO).map(({ id }) => id);
const BOTH_HANDS_ENTER = HANDS.map((id) => [id, ENTER]);
const HAND_SLOTS = slotTokensOf(toolsOf(HERO), { weapon: null, shield: null });

const enterWith = (run: TravelRun, toolId: string, targetId: string) =>
  interact(run, { toolId, targetId, action: ENTER });

function wallBesideFloor({ map }: ServerWorld) {
  const board = boardCellsWithTokens(map);
  for (const { cellType, coordinates } of map.cells) {
    const beside = getHexNeighbors(coordinates).find((at) =>
      canEnter(map.tileAt(at), HERO_ARRIVAL, board),
    );
    if (cellType === 'mountain' && beside) return { cell: coordinates, beside };
  }
  throw new Error('no wall beside the floor');
}

function caveInsideCave() {
  const surface = minedCave(3);
  const visit = goInside(surface.world, surface.top, surface.mined.progress);
  const { cell, beside } = wallBesideFloor(visit.run.world);
  const key = coordinateKey(cell);
  const ids = idsAt(visit.run.world, key);
  const top = ids.at(-1)!;
  const worldSeed = seedShowing(visit.run.world, top, HEXOBJECT_KEYS.CAVE_ENTRANCE);
  const world = { ...visit.run.world, worldSeed };
  teleportHero(world, beside);
  exploreCells(world.map, cell);
  const { run: armed, pickaxe } = toolRun(world);
  const before = { ...visit.run, world, inventory: armed.inventory };
  const token = tokenOnBoard(world.map, top);
  const mined = { ...visit.run, ...after(before, applied(harvest(before, pickaxe, top, MINE))) };
  return { world, key, cell, ids, top, token, pickaxe, before, mined };
}

describe('REQ-PM-001 a cave entrance on a surface boulder', () => {
  it('REQ-PM-001 both hands offer ENTER and the hero enters', () => {
    const { world, top, mined } = minedCave(3);
    const hand = { ...travelRun(world), ...bareHanded(mined) };

    expect(offeredTo(hand, top)).toEqual(BOTH_HANDS_ENTER);
    expect(arrived(enterWith(hand, HANDS[1], top)).destination.locationKey).toBe('cave');
  });
});

describe('a cave entrance on a boulder inside a dungeon', () => {
  it('REQ-PM-002 REQ-PM-003 no hand gets ENTER in the snapshot or in a step reply', () => {
    const { world, cell, top, mined } = caveInsideCave();
    const hand = bareHanded(mined);

    expect(servedTo(hand, top)).toMatchObject({
      kind: 'boulder',
      face: 'BACK',
      activeKind: 'cave-entrance',
      options: [],
    });
    const revealed = revealedTokensOf(world, [cell], 'PLAYER', hand.inventory.equip);
    expect(revealed.find(({ id }) => id === top)?.options).toEqual([]);
  });

  it.each(HANDS)('REQ-PM-004 REQ-PM-005 a direct ENTER with %s changes nothing', (toolId) => {
    const { top, mined } = caveInsideCave();
    const hand = bareHanded(mined);
    const before = stateOf(hand);

    expect(enterWith(hand, toolId, top)).toEqual({
      ok: false,
      code: 'DIMENSION_RELATION_FORBIDDEN',
      events: [],
      effects: [],
    });
    expect(stateOf(hand)).toEqual(before);
  });

  it('REQ-PM-006 the token keeps its object, its outcome and its place on the stack', () => {
    const { world, key, ids, top, token, pickaxe, mined } = caveInsideCave();
    enterWith(bareHanded(mined), HANDS[0], top);

    expect(ids).toHaveLength(5);
    expect(idsAt(world, key)).toEqual(ids);
    expect(tokenOnBoard(world.map, top)).toBe(token);
    expect(token?.twoSided).toEqual({
      activeFace: 'BACK',
      outcome: shows('cave-entrance'),
      back: { construction: { delveProfileId: SCHEME } },
      lifecycle: { consumeOn: 'SUCCESSFUL_RETURN' },
    });
    expectRefused(mined, () => harvest(mined, pickaxe, ids.at(-2)!, MINE), 'TOKEN_COVERED');
  });

  it('REQ-PM-008 MINE in the dungeon still costs 2 Will', () => {
    const { before, mined } = caveInsideCave();

    expect(willOf(mined)).toBe(willOf(before) - 2);
  });

  it('REQ-PM-007 the cave exit still offers ENTER and leads home', () => {
    const { world, mined } = caveInsideCave();
    const exit = exitOf(world);
    const floor = getHexNeighbors(exit.at).find((at) =>
      canEnter(world.map.tileAt(at), HERO_ARRIVAL, boardCellsWithTokens(world.map)),
    )!;
    teleportHero(world, floor);
    const hand = bareHanded(mined);

    expect(tokenCellOf(world.map, exit.id)?.coordinates).toEqual(exit.at);
    expect(offeredTo(hand, exit.id)).toEqual(BOTH_HANDS_ENTER);
    expect(arrived(goHome(hand)).destination.locationKey).toBe('silesia');
  });
});

describe('REQ-PM-007 the offer and the execution read one origin rule', () => {
  const gates = Object.keys(CONTENT).filter((key): key is THexobjectKey => {
    const { actions } = getMeta(key as THexobjectKey);
    return !!actions?.[ENTER] && !!transitionContractOf(gateOf(key as THexobjectKey));
  });
  const offers = (kind: string, location: LocationKey) =>
    interactionOptions(kind, HAND_SLOTS, location).some(({ action }) => action === ENTER);

  function gateOf(kind: THexobjectKey) {
    return HexObjectFactory.create('gate', kind);
  }

  it.each(gates)('REQ-PM-007 %s is offered exactly where its transition resolves', (kind) => {
    const context = { mapId: 'map', delves: undefined };
    const open = LOCATION_KEYS.filter(
      (locationKey) => resolveTransition(gateOf(kind), { ...context, locationKey }).ok,
    );

    expect(LOCATION_KEYS.filter((location) => offers(kind, location))).toEqual(open);
  });

  it('REQ-PM-007 the enabled portals are in the table and each has a board', () => {
    const withTransition = PORTAL_KINDS.filter((kind) => transitionContractOf(gateOf(kind)));

    expect(gates).toEqual(expect.arrayContaining(withTransition));
    for (const kind of withTransition)
      expect(LOCATION_KEYS.some((location) => offers(kind, location))).toBe(true);
  });

  it('REQ-PM-007 the hero portal has no origin rule and is offered everywhere', () => {
    expect(
      LOCATION_KEYS.every((location) => offers(HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT, location)),
    ).toBe(true);
  });
});
