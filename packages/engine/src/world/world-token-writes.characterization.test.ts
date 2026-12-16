import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { DELVE_PROFILES } from '../content/delves';
import { emptyDelves, enterDelveLevel, openDelve } from '../delves/delve-record';
import { EHexActionType } from '../enums/hex-action-type';
import { grantToDraft } from '../inventory/apply-stock';
import { emptyInventoryState } from '../inventory/inventory-state';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { placeMapObject } from '../map/object-placement';
import { installQuestEntrances } from '../quests/world-entrances';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { eventTypes, hexAction, squadWorld } from '../squads/squad-test-setup';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { parseCoordinateKey } from '../boards/board-cell-map';
import { sha256Hex } from '../utils/hash/sha256';
import { createDelveWorld } from './delve-world';
import { GameBoards } from './game-boards';
import { enterPortalWorld, openPortalWorld, type PortalRun } from './portal-world';
import type { ServerWorld } from './server-world';
import type { WorldRun } from './world-commands';
import { testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';
import { servedHidden, servedTop } from './served-tile-test-setup';

const HERO = 'hero-1';

function cellOf(map: HexMapModel, at: IHexCoordinates) {
  const tile = map
    .toJSON()
    .tiles.find(({ coordinates }) => coordinateKey(coordinates) === coordinateKey(at));
  return {
    at: coordinateKey(at),
    hexobject: servedTop(tile) ?? null,
    hiddenObject: servedHidden(tile) ?? null,
  };
}

function tokenCells(map: HexMapModel, key: string): string[] {
  return map.tiles
    .filter((tile) => tokenOn(map, tile)?.hexobjectKey === key)
    .map((tile) => coordinateKey(tile.coordinates));
}

function portalRun(world: ServerWorld): WorldRun {
  const progress = emptyProgressState(HERO);
  progress.knowledge.skills = { a_crest: 1, a_teleport: 6 };
  const inventory = emptyInventoryState(HERO);
  const draft = { current: inventory, events: [] as never[] };
  grantToDraft(draft, HEXOBJECT_KEYS.RETURN_SCROLL, 2, 'dev');
  return { world, progress, inventory: draft.current, heroId: HERO, now: 1_000 };
}

function finders(known: ServerWorld[]) {
  return {
    loadStored: (key: LocationKey) => known.find((w) => w.locationKey === key) ?? null,
    loadById: (id: string) => known.find((w) => w.mapId === id) ?? null,
    create: (key: LocationKey) =>
      createServerWorld(key, `fresh-${key}`, 'seed', HERO, NO_GEAR, testGame()),
  };
}

function freeBeside(world: ServerWorld): IHexCoordinates {
  return getHexNeighbors(world.heroCoordinates!).find((hex) => {
    const tile = world.map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(hex));
    return !!tile && tile.terrain === 'ground' && tokenIdOn(world.map, tile) === null && !tile.exit;
  })!;
}

describe('REQ-ACT-08 characterization: Return Scroll portals are placed and removed', () => {
  it.skip('opening, entering and returning leave the same cells and events', () => {
    const silesia = createServerWorld('silesia', 'silesia-1', 'seed', HERO, NO_GEAR, testGame());
    const camp = createServerWorld('camping', 'camp-1', 'seed', HERO, NO_GEAR, testGame());
    const target = freeBeside(silesia);
    const opened = openPortalWorld(portalRun(silesia), target);
    if (!opened.ok) throw new Error(opened.code);
    const openedCell = cellOf(opened.world.map, target);
    teleportHero(silesia, { ...opened.world.heroCoordinates! });
    const run: PortalRun = {
      ...portalRun(silesia),
      progress: opened.progress,
      inventory: opened.inventory,
      ...finders([silesia, camp]),
      game: testGame(),
    };
    const there = enterPortalWorld(run);
    if (!there.ok) throw new Error(there.code);
    const [campHex] = tokenCells(there.destination.map, HEXOBJECT_KEYS.RETURN_PORTAL);
    const campCell = cellOf(there.destination.map, there.progress.portal!.campHex!);
    const back = enterPortalWorld({
      ...portalRun(there.destination),
      progress: there.progress,
      ...finders([silesia, there.destination]),
      game: testGame(),
    });
    if (!back.ok) throw new Error(back.code);
    expect({
      opened: { cell: openedCell, events: opened.events, tileDiffs: opened.tileDiffs },
      there: { campHex, campCell, events: there.events },
      back: {
        events: back.events,
        silesia: tokenCells(silesia.map, HEXOBJECT_KEYS.RETURN_PORTAL),
        camp: tokenCells(there.destination.map, HEXOBJECT_KEYS.RETURN_PORTAL),
        cells: [
          cellOf(silesia.map, target),
          cellOf(there.destination.map, parseCoordinateKey(campHex)),
        ],
      },
    }).toMatchSnapshot();
  });
});

describe('REQ-ACT-09 characterization: a quest entrance is placed and removed', () => {
  it.skip('accepting places one marker and dropping the quest takes it off', () => {
    const world = createServerWorld('silesia', 'silesia-map', 'seed', 'hero', NO_GEAR, testGame());
    const progress = emptyProgressState('hero');
    progress.quests.active.push({ questId: 'seeker-1', progress: 0, state: 'active' });
    const placed = installQuestEntrances(world, progress);
    const [marker] = tokenCells(world.map, HEXOBJECT_KEYS.TREASURE_MAP);
    const tile = world.map.tiles.find((t) => coordinateKey(t.coordinates) === marker)!;
    const placedCell = cellOf(world.map, tile.coordinates);
    const bindings = { ...world.questEntrances };
    progress.quests.active = [];
    const removed = installQuestEntrances(world, progress);
    expect({
      placed,
      placedCell,
      bindings,
      removed,
      removedCell: cellOf(world.map, tile.coordinates),
      left: tokenCells(world.map, HEXOBJECT_KEYS.TREASURE_MAP),
    }).toMatchSnapshot();
  });
});

describe('REQ-ACT-10 characterization: map object placement on an empty or a replaced cell', () => {
  it.skip('empty and replace write the same cells', () => {
    const world = createServerWorld('silesia', 'silesia-map', 'seed', 'hero', NO_GEAR, testGame());
    const empty = freeBeside(world);
    const onEmpty = placeMapObject(world.map, HEXOBJECT_KEYS.TREASURE_MAP, {
      strategy: 'empty',
      coordinates: empty,
    });
    const replaced = placeMapObject(world.map, HEXOBJECT_KEYS.RETURN_PORTAL, {
      strategy: 'replace',
      coordinates: empty,
      expectedObjectKey: HEXOBJECT_KEYS.TREASURE_MAP,
    });
    const game = GameBoards.ofBoard(world.map);
    expect({
      onEmpty,
      replaced,
      cell: cellOf(world.map, empty),
      oldTokenHeld: onEmpty.ok ? game.tokenById(onEmpty.object.id) !== null : null,
    }).toMatchSnapshot();
  });
});

describe('REQ-ACT-11 characterization: scouting a squad marks it scouted', () => {
  it.skip('the squad cell and the events after SCOUT', () => {
    const at = { columnIndex: 4, rowIndex: 4 };
    const state = squadWorld({
      squads: [{ key: HEXOBJECT_KEYS.SKELETON_PACK, at }],
      hero: { columnIndex: 3, rowIndex: 4 },
    });
    const events = hexAction(state, EHexActionType.SCOUT, at);
    expect({ events: eventTypes(events), cell: cellOf(state.map, at) }).toMatchSnapshot();
  });
});

describe('REQ-ACT-12 characterization: a fresh delve level and a tile list change', () => {
  it.skip('a fresh level keeps its token ids, serial and hash', () => {
    const opened = openDelve(emptyDelves(), {
      heroId: HERO,
      entranceId: 'silesia.10-3',
      secret: 'act-12',
      profile: DELVE_PROFILES[0],
    });
    let { delves, record } = opened;
    const levels = opened.record.levels.map(({ index }) => {
      if (index > 0)
        ({ delves, record } = enterDelveLevel(delves, record, { heroId: HERO, index }));
      const world = createDelveWorld(record, HERO, NO_GEAR, testGame());
      const json = world.map.toJSON();
      return {
        mapId: world.mapId,
        tokenIds: world.map.tokenIds,
        ids: json.tiles.flatMap((tile) =>
          [servedTop(tile)?.id, servedHidden(tile)?.id].filter(Boolean),
        ).length,
        hash: sha256Hex(JSON.stringify(json)),
      };
    });
    expect(levels).toMatchSnapshot();
  });

  it.skip('dropping a tile from the board releases its tokens and keeps the rest', () => {
    const world = createServerWorld('silesia', 'silesia-map', 'seed', 'hero', NO_GEAR, testGame());
    const game = GameBoards.ofBoard(world.map);
    const dropped = world.map.tiles.find((tile) => tokenOn(world.map, tile))!;
    const kept = world.map.tiles.filter((tile) => tile !== dropped && tokenOn(world.map, tile));
    const droppedId = tokenIdOn(world.map, dropped)!;
    world.map.tiles = world.map.tiles.filter((tile) => tile !== dropped);
    world.map.tiles = [...world.map.tiles, dropped];
    expect({
      droppedHeld: game.tokenById(droppedId) !== null,
      droppedCell: tokenIdOn(world.map, dropped),
      keptHeld: kept.every(
        (tile) => game.tokenById(tokenIdOn(world.map, tile)!) === tokenOn(world.map, tile),
      ),
      tokens: world.map.toJSON().tiles.filter((tile) => servedTop(tile)).length,
    }).toMatchSnapshot();
  });
});
