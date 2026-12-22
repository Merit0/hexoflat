import { z } from 'zod';
import type { ProgressState } from '../aggregates/progress-state';
import { delveProfileOf } from '../content/delves';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import { executeDelveCommand } from '../delves/delve-commands';
import { isBuilt, planDelveLevels } from '../delves/delve-levels';
import { delveEntranceId, openDelveAt, type DelveRecord } from '../delves/delve-record';
import { isEnterableTile } from '../hero-movement/move-planner';
import { findShortestPath } from '../hero-movement/pathfinding-service';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { isDelveLocation, LOCATION_KEYS } from '../registry/location-key';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { secretPathFinished } from '../delves/secret-path';
import { revealHeroSight, type HeroSight } from '../map/hero-fog';
import type { BoardCell } from '../boards/board-queries';
import { stepDelveEntryPuzzle } from './delve-entry-puzzle';
import { gameDayAt } from '../game-day/game-day';
import { asSquad, squadsSeeing } from '../squads/squad-state';
import type { ServerWorld } from './server-world';
import { tokenIdOn, tokenOn } from './token-commands';
import { carryHero, heroCellOf } from './hero-presence';

const KNOWN_KEYS = new Set<string>(Object.values(HEXOBJECT_KEYS));
const FIXTURE_SIGHT: HeroSight = { equip: {} };

const hexSchema = z.object({ columnIndex: z.number().int(), rowIndex: z.number().int() }).strict();

export const worldFixtureSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('route-to-token'),
      key: z.string().refine((key) => KNOWN_KEYS.has(key)),
    })
    .strict(),
  z
    .object({
      kind: z.literal('route-to-hex'),
      to: hexSchema,
      beside: z.boolean().default(false),
      throughSquads: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      kind: z.literal('find-tokens'),
      key: z.string().min(1),
    })
    .strict(),
  z.object({ kind: z.literal('delve-step'), to: hexSchema.optional() }).strict(),
  z.object({ kind: z.literal('solve-entry-puzzle') }).strict(),
]);

export type WorldFixture = z.infer<typeof worldFixtureSchema>;

export const relocateFixtureSchema = z.object({ locationKey: z.enum(LOCATION_KEYS) }).strict();

export type RelocateFixture = z.infer<typeof relocateFixtureSchema>;

export interface WorldFixtureResult {
  coordinates: { columnIndex: number; rowIndex: number };
  route?: IHexCoordinates[];
  found?: { coordinates: IHexCoordinates; locked: boolean }[];
}

interface RouteOptions {
  throughSquads?: boolean;
  avoidZones?: boolean;
}

function serverRoute(
  world: ServerWorld,
  to: IHexCoordinates,
  { throughSquads = false, avoidZones = false }: RouteOptions = {},
): IHexCoordinates[] | null {
  const from = heroCellOf(world);
  if (!from) return null;
  const tiles = world.map.cells.map((tile) => {
    const hexobject = tokenOn(world.map, tile);
    return {
      coordinates: tile.coordinates,
      cellType: tile.cellType,
      isRevealed: true,
      hexobject: throughSquads && asSquad(hexobject) ? null : hexobject,
    };
  });
  const isOccupied = ({ coordinates }: BoardCell) =>
    avoidZones && squadsSeeing(world.map, coordinates).length > 0;
  return findShortestPath({ cells: tiles, isOccupied }, from, to)?.slice(1) ?? null;
}

function routeBeside(
  world: ServerWorld,
  target: IHexCoordinates,
  options: RouteOptions = {},
): IHexCoordinates[] | null {
  const [route] = getHexNeighbors(target)
    .flatMap((beside) => {
      const path = serverRoute(world, beside, options);
      return path ? [path] : [];
    })
    .sort((a, b) => a.length - b.length);
  return route ?? null;
}

function routeToToken(world: ServerWorld, key: string): WorldFixtureResult | null {
  const marked = world.map.cells.filter((tile) => tokenOn(world.map, tile)?.hexobjectKey === key);
  if (marked.length !== 1) return null;
  const target = marked[0].coordinates;
  const route = routeBeside(world, target);
  if (!route) return null;
  return { coordinates: { ...target }, route };
}

function routeToHex(
  world: ServerWorld,
  fixture: Extract<WorldFixture, { kind: 'route-to-hex' }>,
): WorldFixtureResult | null {
  const options = { throughSquads: fixture.throughSquads };
  const route = fixture.beside
    ? routeBeside(world, fixture.to, options)
    : serverRoute(world, fixture.to, options);
  if (!route) return null;
  return { coordinates: { ...fixture.to }, route };
}

function findTokens(world: ServerWorld, key: string): WorldFixtureResult | null {
  const at = heroCellOf(world);
  if (!at) return null;
  const found = world.map.cells.flatMap((tile) => {
    const { coordinates } = tile;
    const hexobject = tokenOn(world.map, tile);
    return hexobject?.hexobjectKey === key
      ? [
          {
            coordinates: { ...coordinates },
            locked:
              hexobject.groupType === EHexobjectGroup.CONSTRUCTION &&
              !!hexobject.construction.isLocked,
          },
        ]
      : [];
  });
  return { coordinates: { ...at }, found };
}

function delveStep(world: ServerWorld, to?: IHexCoordinates): WorldFixtureResult | null {
  const from = heroCellOf(world);
  if (!from || !isDelveLocation(world.locationKey)) return null;
  if (to) {
    const [step] = routeBeside(world, to, { avoidZones: true }) ?? [];
    return { coordinates: { ...(step ?? from) }, route: step ? [{ ...step }] : [] };
  }
  const walkable = getHexNeighbors(from).filter((at) => {
    const tile = world.map.cells.find(
      (candidate) => coordinateKey(candidate.coordinates) === coordinateKey(at),
    );
    return (
      !!tile &&
      !tile.mapConnector &&
      tokenIdOn(world.map, tile) === null &&
      isEnterableTile(world.map, at)
    );
  });
  const step = walkable.find((at) => squadsSeeing(world.map, at).length === 0) ?? walkable[0];
  return step ? { coordinates: { ...step } } : null;
}

function solveEntryPuzzle(world: ServerWorld): WorldFixtureResult | null {
  const puzzle = world.entryPuzzle;
  const at = heroCellOf(world);
  if (!puzzle || puzzle.solved > 0 || secretPathFinished(puzzle) || !at) return null;
  if (coordinateKey(at) !== coordinateKey(puzzle.origin)) return null;
  let from = puzzle.origin;
  for (const target of puzzle.trail) {
    stepDelveEntryPuzzle(world, undefined, from, target);
    revealHeroSight(world.map, target, FIXTURE_SIGHT);
    from = target;
  }
  carryHero(world, from);
  return {
    coordinates: { columnIndex: from.columnIndex, rowIndex: from.rowIndex },
    route: puzzle.trail.map((hex) => ({ ...hex })),
  };
}

export function applyWorldFixture(
  world: ServerWorld,
  fixture: WorldFixture,
): WorldFixtureResult | null {
  if (fixture.kind === 'route-to-token') return routeToToken(world, fixture.key);
  if (fixture.kind === 'route-to-hex') return routeToHex(world, fixture);
  if (fixture.kind === 'find-tokens') return findTokens(world, fixture.key);
  if (fixture.kind === 'delve-step') return delveStep(world, fixture.to);
  return solveEntryPuzzle(world);
}

export interface DelveFixtureRun {
  progress: ProgressState;
  surface: ServerWorld;
  now: number;
  holdsLevel(mapId: string): boolean;
}

export function enterDelveFixture(
  run: DelveFixtureRun,
): { progress: ProgressState; record: DelveRecord; fresh: boolean } | null {
  const { progress, surface, now } = run;
  const [entrance] = drawnDelveEntrances(surface.locationKey);
  if (!entrance) return null;
  const { heroId } = progress.knowledge;
  const entranceId = delveEntranceId(surface.locationKey, entrance.hex);
  const outcome = executeDelveCommand(
    progress.delves,
    { type: 'ENTER_DELVE', payload: { heroId, entranceId } },
    {
      dayId: gameDayAt(progress.day, now).day.id,
      mapId: surface.map.id,
      secret: surface.worldSeed,
      profile: delveProfileOf(entrance.profileId),
      holdsLevel: (mapId) => run.holdsLevel(mapId),
    },
  );
  if (!outcome.ok || !outcome.entered) return null;
  return { progress: { ...progress, delves: outcome.delves }, ...outcome.entered };
}

export const delveSeedFixtureSchema = z.object({ seed: z.string().min(1).max(128) }).strict();

export type DelveSeedFixture = z.infer<typeof delveSeedFixtureSchema>;

export function pinDelveSeed(progress: ProgressState, seed: string): ProgressState | null {
  const mapId = progress.presence?.mapId;
  const record = mapId ? openDelveAt(progress.delves, mapId) : undefined;
  if (!record || !progress.delves || record.currentLevel !== 0) return null;
  if (record.levels.some((level) => level.index > 0 && isBuilt(level))) return null;
  const { boards } = record.generation;
  const levels = planDelveLevels(delveProfileOf(record.profileId), seed).map((level) =>
    level.index === 0
      ? record.levels[0]
      : { ...level, recipeVersion: boards[level.kind].recipe.version },
  );
  const records = { ...progress.delves.records, [record.entranceId]: { ...record, seed, levels } };
  return { ...progress, delves: { ...progress.delves, records } };
}
