import { z } from 'zod';
import type { ProgressState } from '../aggregates/progress-state';
import { DELVE_PROFILES, delveProfileOf } from '../content/delves';
import { leadsToDelve } from '../content/delves/validate-delves';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import { executeDelveCommand } from '../delves/delve-commands';
import { delveEntranceId, type DelveRecord } from '../delves/delve-record';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { isEnterableTile } from '../hero-movement/move-planner';
import { findShortestPath } from '../hero-movement/pathfinding-service';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { LOCATION_KEYS } from '../registry/location-key';
import { isTokenType, mintBaseToken, tokenSourceIdOf } from '../tokens/game-tokens';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { gameDayAt } from '../game-day/game-day';
import { asSquad } from '../squads/squad-state';
import { worldDropContext, type ServerWorld } from './server-world';
import { diffTiles, snapshotTiles, type TileDiff } from './tile-diff';

const KNOWN_KEYS = new Set<string>(Object.values(HEXOBJECT_KEYS));

const hexSchema = z.object({ columnIndex: z.number().int(), rowIndex: z.number().int() }).strict();

export const worldFixtureSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('place-hexobject'),
      key: z.string().refine((key) => KNOWN_KEYS.has(key)),
    })
    .strict(),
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
]);

export type WorldFixture = z.infer<typeof worldFixtureSchema>;

export const relocateFixtureSchema = z.object({ locationKey: z.enum(LOCATION_KEYS) }).strict();

export type RelocateFixture = z.infer<typeof relocateFixtureSchema>;

export interface WorldFixtureResult {
  coordinates: { columnIndex: number; rowIndex: number };
  tileDiffs: TileDiff[];
  route?: IHexCoordinates[];
}

function serverRoute(
  world: ServerWorld,
  to: IHexCoordinates,
  throughSquads = false,
): IHexCoordinates[] | null {
  const from = world.heroCoordinates;
  if (!from) return null;
  const tiles = world.map.tiles.map((tile) => ({
    coordinates: tile.coordinates,
    terrain: tile.terrain,
    movementBlocked: tile.movementBlocked,
    isRevealed: true,
    hexobject: throughSquads && asSquad(tile.hexobject) ? null : tile.hexobject,
  }));
  return findShortestPath({ tiles }, from, to)?.slice(1) ?? null;
}

function routeBeside(
  world: ServerWorld,
  target: IHexCoordinates,
  throughSquads = false,
): IHexCoordinates[] | null {
  const [route] = getHexNeighbors(target)
    .flatMap((beside) => {
      const path = serverRoute(world, beside, throughSquads);
      return path ? [path] : [];
    })
    .sort((a, b) => a.length - b.length);
  return route ?? null;
}

function routeToToken(world: ServerWorld, key: string): WorldFixtureResult | null {
  const marked = world.map.tiles.filter((tile) => tile.hexobject?.hexobjectKey === key);
  if (marked.length !== 1) return null;
  const target = marked[0].coordinates;
  const route = routeBeside(world, target);
  if (!route) return null;
  return { coordinates: { ...target }, tileDiffs: [], route };
}

function routeToHex(
  world: ServerWorld,
  fixture: Extract<WorldFixture, { kind: 'route-to-hex' }>,
): WorldFixtureResult | null {
  const route = fixture.beside
    ? routeBeside(world, fixture.to, fixture.throughSquads)
    : serverRoute(world, fixture.to, fixture.throughSquads);
  if (!route) return null;
  return { coordinates: { ...fixture.to }, tileDiffs: [], route };
}

export function applyWorldFixture(
  world: ServerWorld,
  fixture: WorldFixture,
): WorldFixtureResult | null {
  if (fixture.kind === 'route-to-token') return routeToToken(world, fixture.key);
  if (fixture.kind === 'route-to-hex') return routeToHex(world, fixture);
  const at = world.heroCoordinates;
  if (!at) return null;
  const spot = getHexNeighbors(at).find((coord) => isEnterableTile(world.map, coord));
  const tile = spot
    ? world.map.tiles.find(
        (candidate) =>
          candidate.coordinates.columnIndex === spot.columnIndex &&
          candidate.coordinates.rowIndex === spot.rowIndex,
      )
    : undefined;
  if (!spot || !tile) return null;
  const before = snapshotTiles(world.map);
  const key = fixture.key as THexobjectKey;
  const token = isTokenType(key)
    ? mintBaseToken(
        {
          seed: world.worldSeed,
          sourceId: tokenSourceIdOf('dev', world.mapId, coordinateKey(spot)),
          dropContext: worldDropContext(world),
        },
        key,
        0,
      )
    : undefined;
  const entrance = leadsToDelve(key) ? { delveProfileId: DELVE_PROFILES[0].id } : {};
  tile.hexobject = HexObjectFactory.create(
    key,
    spot,
    { ...(token ? { token } : {}), ...entrance },
    world.map.mintTokenId(),
  );
  return {
    coordinates: { columnIndex: spot.columnIndex, rowIndex: spot.rowIndex },
    tileDiffs: diffTiles(before, world.map),
  };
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
      mapId: surface.mapId,
      secret: surface.worldSeed,
      profile: delveProfileOf(entrance.profileId),
      holdsLevel: (mapId) => run.holdsLevel(mapId),
    },
  );
  if (!outcome.ok || !outcome.entered) return null;
  return { progress: { ...progress, delves: outcome.delves }, ...outcome.entered };
}
