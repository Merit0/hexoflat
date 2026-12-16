import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { battleWith, hero, skeleton } from '../battle/battle-test-setup';
import { carriedDelveKey, grantDelveKey } from '../delves/delve-keys';
import { delveCooldownEnd, openDelveAt } from '../delves/delve-record';
import { gameDayAt } from '../game-day/game-day';
import { toAggregate } from '../inventory/inventory-adapter';
import { grantToDraft } from '../inventory/apply-stock';
import type { InventoryState } from '../inventory/inventory-state';
import { countItem } from '../inventory/plan-stock';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { bossVictory, game, inside, standBeside } from './delve-world-test-setup';
import { fleePortalWorld } from './flee-portal-world';
import { enterPortalWorld, openPortalWorld } from './portal-world';
import { leaveLostLevel, respawnWorld } from './respawn-world';
import { heroJourneyOf, homeOf, journeyOf, type Journey } from './journey';
import type { BoardOwner } from './board-owner';
import type { ServerWorld } from './server-world';
import { travelWorld } from './travel';
import type { TravelArrival, TravelOutcome, TravelRun } from './travel-types';
import { testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { heroTileOn } from './hero-presence-test-setup';
import { openBoard } from './open-board';
import { serializeWorldDocument } from './static-board-document';
import { GameBoards } from './game-boards';
import { presenceOn } from './board-arrival';
import type { Presence } from '../aggregates/progress-state';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import { teleportHero } from './hero-presence-test-setup';

export type JourneyVia =
  'GATE' | 'ENTRANCE' | 'EDGE' | 'SCROLL' | 'PORTAL' | 'FLEE' | 'DEATH' | 'RELOAD' | 'LOST';

export interface JourneyStep {
  path: string;
  via: JourneyVia;
  gate: THexobjectKey | null;
  before: Journey;
  after: Journey;
  from: string;
  landed: { board: string; mapId: string; cell: IHexCoordinates | null };
  visitsBefore: string[];
  visitsAfter: string[];
  removed: { mapId: string; owner: BoardOwner | null }[];
}

export interface HeroLanding {
  path: string;
  via: JourneyVia;
  instance: THexobject | null;
  standing: THexobject | null;
  cell: string;
  expected: string;
  leftSource: boolean | null;
  presence: { stored: Presence | null; token: Presence };
  journey: { stored: Journey; token: Journey };
}

export interface JourneyTable {
  docs: Map<string, ServerWorld>;
  save(world: ServerWorld): void;
  run: TravelRun;
  gate: IHexCoordinates | null;
  trail: JourneyStep[];
  landings?: HeroLanding[];
}

interface Move {
  from: string;
  path: string;
  via: JourneyVia;
  gate?: THexobjectKey;
  before: Journey;
  visitsBefore: string[];
}

function moveOf(table: JourneyTable, path: string, via: JourneyVia, gate?: THexobjectKey): Move {
  return {
    from: table.run.world.mapId,
    path,
    via,
    gate,
    before: journeyOf(table.run.progress),
    visitsBefore: builtLevels(table.run),
  };
}

function builtLevels(run: TravelRun): string[] {
  return Object.values(run.progress.delves?.records ?? {})
    .filter(({ status }) => status === 'OPEN')
    .flatMap(({ levels }) => levels.flatMap(({ mapId }) => (mapId ? [mapId] : [])));
}

function track(
  table: JourneyTable,
  move: Move,
  removed: string[],
  owners: Map<string, BoardOwner>,
  source: ServerWorld | null,
): void {
  const { world, progress } = table.run;
  (table.landings ??= []).push(landingOf(table, move, source));
  table.trail.push({
    path: move.path,
    via: move.via,
    gate: move.gate ?? null,
    before: move.before,
    after: journeyOf(progress),
    from: move.from,
    landed: { board: world.locationKey, mapId: world.mapId, cell: world.heroCoordinates },
    visitsBefore: move.visitsBefore,
    visitsAfter: builtLevels(table.run),
    removed: removed.map((mapId) => ({ mapId, owner: owners.get(mapId) ?? null })),
  });
}

function landingOf(table: JourneyTable, move: Move, source: ServerWorld | null): HeroLanding {
  const { world, progress, heroId } = table.run;
  const tile = heroTileOn(world.map, heroId);
  const crossed = source && source.map !== world.map && move.via !== 'RELOAD';
  return {
    path: move.path,
    via: move.via,
    instance: GameBoards.ofBoard(world.map).tokenById(heroId),
    standing: tile ? tokenOn(world.map, tile, 'ACTOR') : null,
    cell: at(tile?.coordinates),
    expected: at(world.heroCoordinates),
    leftSource: crossed ? heroTileOn(source.map, heroId) === null : null,
    presence: { stored: progress.presence, token: presenceOn(world) },
    journey: { stored: journeyOf(progress), token: heroJourneyOf(progress, world) },
  };
}

function ownersOf(table: JourneyTable, extra: ServerWorld[] = []): Map<string, BoardOwner> {
  return new Map(
    [...table.docs.values(), ...extra].map((world) => [world.mapId, world.owner] as const),
  );
}

export interface JourneyRow {
  path: string;
  from: string;
  to: string;
  presence: string;
  visits: string[];
  removed: string[];
  stored: string[];
  will: number;
  hearts: number;
  trips: number;
  scrolls: number;
  keys: number;
  portal: string | null;
  events: string[];
}

const at = (hex: IHexCoordinates | null | undefined) =>
  hex ? `${hex.columnIndex},${hex.rowIndex}` : 'none';

function equipped(run: TravelRun): TravelRun {
  run.progress.knowledge.skills = { a_crest: 1, a_teleport: 6 };
  run.progress.knowledge.current = 200;
  const draft = { current: run.inventory, events: [] as never[] };
  grantToDraft(draft, HEXOBJECT_KEYS.RETURN_SCROLL, 3, 'dev');
  run.inventory = draft.current;
  return run;
}

export function surfaceTable(): JourneyTable {
  const { docs, run, save } = game();
  return { docs, save, run: equipped(run), gate: null, trail: [] };
}

export function visitTable(profileId = 'silesia-cave-south'): JourneyTable {
  const table = inside(profileId);
  table.run.progress.knowledge.skills = { a_crest: 1, a_teleport: 6 };
  const draft = { current: table.run.inventory, events: [] as never[] };
  grantToDraft(draft, HEXOBJECT_KEYS.RETURN_SCROLL, 3, 'dev');
  table.run = { ...table.run, inventory: draft.current };
  return {
    docs: table.docs,
    save: table.save,
    run: table.run,
    gate: table.gate.coordinates,
    trail: [],
  };
}

export function bossTable(): JourneyTable {
  const { table, run } = bossVictory();
  table.save(run.world);
  equipped(run);
  return { docs: table.docs, save: table.save, run, gate: table.gate.coordinates, trail: [] };
}

function delveKeys(inventory: InventoryState): number {
  return inventory.bag.filter((item) => item?.key === HEXOBJECT_KEYS.DELVE_KEY).length;
}

function visitsOf(run: TravelRun): string[] {
  return Object.values(run.progress.delves?.records ?? {}).map((record) =>
    record.status === 'OPEN'
      ? `${record.profileId} OPEN level ${record.currentLevel} of ${record.levels.filter((level) => level.mapId).length} built${record.bossDefeated ? ' boss defeated' : ''}`
      : `${record.profileId} CLOSED until ${record.closedUntilDay}`,
  );
}

function rowOf(
  table: JourneyTable,
  path: string,
  from: ServerWorld,
  removed: string[],
  events: { type: string }[],
): JourneyRow {
  const { run } = table;
  const { presence, portal } = run.progress;
  return {
    path,
    from: from.locationKey,
    to: `${run.world.locationKey}@${at(run.world.heroCoordinates)} ${run.world.mapId}`,
    presence: presence
      ? `${presence.locationKey}@${at(presence.coordinates)} ${presence.mapId}`
      : 'none',
    visits: visitsOf(run),
    removed: [...removed],
    stored: [...table.docs.keys()].sort(),
    will: run.progress.knowledge.current,
    hearts: run.progress.health.current,
    trips: run.progress.trips,
    scrolls: countItem(toAggregate(run.inventory), HEXOBJECT_KEYS.RETURN_SCROLL),
    keys: delveKeys(run.inventory),
    portal: portal
      ? `${portal.originLocationKey}@${at(portal.originHex)} ${portal.originMapId} camp ${at(portal.campHex)}`
      : null,
    events: events.map(({ type }) => type).filter((type) => !type.startsWith('FOG')),
  };
}

function landed(table: JourneyTable, move: Move, out: TravelOutcome): JourneyRow {
  const { path } = move;
  if (!out.ok) throw new Error(`${path}: ${out.code}`);
  const arrival: TravelArrival = out;
  const owners = ownersOf(table, [arrival.departed, arrival.destination, ...arrival.touched]);
  for (const world of [...arrival.touched, arrival.departed, arrival.destination])
    if (!arrival.removed.includes(world.mapId)) table.save(world);
  for (const mapId of arrival.removed) table.docs.delete(mapId);
  table.run = {
    ...table.run,
    world: arrival.destination,
    progress: arrival.progress,
    inventory: arrival.inventory,
  };
  track(table, move, arrival.removed, owners, arrival.departed);
  return rowOf(table, path, arrival.departed, arrival.removed, arrival.events);
}

function unlockedFor(
  table: JourneyTable,
  key: THexobjectKey,
  gate: IHexCoordinates,
): InventoryState {
  const gateTile = table.run.world.map.tiles.find(
    (tile) => coordinateKey(tile.coordinates) === coordinateKey(gate),
  );
  const object = gateTile ? tokenOn(table.run.world.map, gateTile) : undefined;
  const draft = { current: table.run.inventory, events: [] };
  if (
    key === HEXOBJECT_KEYS.DELVE_DESCENT &&
    object?.groupType === EHexobjectGroup.CONSTRUCTION &&
    object.construction.isLocked &&
    !carriedDelveKey(table.run.inventory, table.run.world.mapId)
  )
    grantDelveKey(draft, table.run.world.mapId);
  return draft.current ?? table.run.inventory;
}

export function throughGate(table: JourneyTable, path: string, key: THexobjectKey): JourneyRow {
  const gate = standBeside(table.run.world, key);
  table.run.inventory = unlockedFor(table, key, gate);
  const move = moveOf(table, path, 'GATE', key);
  return landed(table, move, travelWorld(table.run, { kind: 'gate', coordinates: gate }));
}

export function throughEntrance(table: JourneyTable, path: string): JourneyRow {
  const gate = table.gate!;
  const beside = getHexNeighbors(gate).find((hex) =>
    table.run.world.map.tiles.some(
      (tile) =>
        coordinateKey(tile.coordinates) === coordinateKey(hex) &&
        tokenIdOn(table.run.world.map, tile) === null &&
        tile.terrain === 'ground',
    ),
  )!;
  teleportHero(table.run.world, { ...beside });
  const move = moveOf(table, path, 'ENTRANCE');
  return landed(table, move, travelWorld(table.run, { kind: 'gate', coordinates: gate }));
}

export function acrossEdge(table: JourneyTable, path: string, column: number): JourneyRow {
  const exit = table.run.world.map.tiles.find(
    (tile) => tile.exit && tile.coordinates.columnIndex === column,
  )!;
  teleportHero(table.run.world, { ...exit.coordinates });
  const move = moveOf(table, path, 'EDGE');
  return landed(table, move, travelWorld(table.run, { kind: 'exit' }));
}

function freeBeside(world: ServerWorld): IHexCoordinates {
  return getHexNeighbors(world.heroCoordinates!).find((hex) => {
    const tile = world.map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(hex));
    return !!tile && tile.terrain === 'ground' && tokenIdOn(world.map, tile) === null && !tile.exit;
  })!;
}

export function scrollOut(table: JourneyTable, path: string): JourneyRow {
  const opened = openPortalWorld(table.run, freeBeside(table.run.world));
  if (!opened.ok) throw new Error(`${path}: ${opened.code}`);
  table.run = {
    ...table.run,
    world: opened.world,
    progress: opened.progress,
    inventory: opened.inventory,
  };
  const move = moveOf(table, path, 'SCROLL');
  return landed(table, move, enterPortalWorld(table.run));
}

export function openScroll(table: JourneyTable): void {
  const opened = openPortalWorld(table.run, freeBeside(table.run.world));
  if (!opened.ok) throw new Error(opened.code);
  table.run = {
    ...table.run,
    world: opened.world,
    progress: opened.progress,
    inventory: opened.inventory,
  };
}

export function holdKey(table: JourneyTable): void {
  const draft = { current: table.run.inventory, events: [] };
  grantDelveKey(draft, table.run.world.mapId);
  table.run.inventory = draft.current ?? table.run.inventory;
}

export function portalBack(table: JourneyTable, path: string): JourneyRow {
  const move = moveOf(table, path, 'PORTAL');
  return landed(table, move, enterPortalWorld(table.run));
}

export function flee(table: JourneyTable, path: string): JourneyRow {
  const { run } = table;
  run.world.battle = battleWith([
    hero({ columnIndex: 9, rowIndex: 8 }, { id: run.heroId, hp: 5 }),
    skeleton('enemy', { columnIndex: 10, rowIndex: 8 }),
  ]);
  run.progress.health.current = 2.5;
  const record = openDelveAt(run.progress.delves, run.world.mapId)!;
  const { day } = gameDayAt(run.progress.day, run.now);
  return landed(
    table,
    moveOf(table, path, 'FLEE'),
    fleePortalWorld(run, {
      battleId: run.world.battle.id,
      closedUntilDay: delveCooldownEnd(record, day.id),
    }),
  );
}

export function die(table: JourneyTable, path: string): JourneyRow {
  table.run.progress.health.current = 0;
  const move = moveOf(table, path, 'DEATH');
  return landed(table, move, respawnWorld(table.run));
}

export function reload(table: JourneyTable, path: string): JourneyRow {
  const { run } = table;
  const move = moveOf(table, path, 'RELOAD');
  const from = run.world;
  const document: unknown = JSON.parse(JSON.stringify(serializeWorldDocument(from)));
  run.world = openBoard(
    { kind: 'STORED', document, now: run.now },
    { heroId: run.heroId, sight: run.inventory, game: testGame(), presence: run.progress.presence },
  );
  table.save(run.world);
  track(table, move, [], ownersOf(table), from);
  return rowOf(table, path, from, [], []);
}

export function loseLevel(table: JourneyTable, path: string): JourneyRow {
  const { run } = table;
  const move = moveOf(table, path, 'LOST');
  const from = run.world;
  const owners = ownersOf(table);
  table.docs.delete(from.mapId);
  const camp = run.loadStored(homeOf(move.before).board)!;
  const home = leaveLostLevel(run.progress, camp, run.inventory);
  for (const mapId of home.removed) table.docs.delete(mapId);
  table.run = { ...run, world: camp, progress: home.progress, inventory: home.inventory };
  track(table, move, home.removed, owners, null);
  return rowOf(table, path, from, [from.mapId, ...home.removed], home.events);
}
