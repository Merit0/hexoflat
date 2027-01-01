import { heroCellOf } from './hero-presence';
import { vi } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { DELVE_PROFILES } from '../content/delves';
import { executeDelveCommand } from '../delves/delve-commands';
import { currentLevelOf, delveEntranceId } from '../delves/delve-record';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { applyEffectsCommand } from '../effects/apply-effects';
import { emptyInventoryState } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { LocationKey } from '../registry/location-key';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { type ServerWorld } from './server-world';
import { EHexActionType } from '../enums/hex-action-type';
import { interact } from '../token-interaction/interact';
import { toolsOf } from '../tools/hero-tools';
import { presenceOn } from './board-arrival';
import { createDelveWorld } from './delve-world';
import type { TravelOutcome, TravelRun } from './travel-types';
import { NO_GEAR } from './hero-sight-test-setup';

import { exploreCells } from './exploration-test-setup';
import { fixtureTokenId } from './token-ids-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { bottomTokenOn, concealedTokenOn, tokenIdOn, tokenOn } from './token-commands';
import {
  createServerWorld,
  createServerWorldWithoutHero,
  teleportHero,
  withTestHeroBack,
} from './hero-presence-test-setup';

export const HERO = 'hero-1';
export const SEED = 'seed';
export const [NORTH, WEST] = DELVE_PROFILES.map(({ id }) => id);

export function game() {
  const docs = new Map<string, ServerWorld>();
  const boards = testGame();
  const index: Partial<Record<LocationKey, string>> = {};
  const save = (world: ServerWorld) => {
    docs.set(world.map.id, world);
    index[world.locationKey] = world.map.id;
  };
  save(createServerWorldWithoutHero('camping', 'camping-1', SEED, HERO, NO_GEAR, boards));
  save(createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, boards));
  const create = vi.fn((key: LocationKey) =>
    createServerWorldWithoutHero(key, `fresh-${key}`, SEED, HERO, NO_GEAR, boards),
  );
  const run: TravelRun = {
    world: docs.get('silesia-1')!,
    progress: emptyProgressState(HERO),
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now: 1_000,
    loadStored: (key) => docs.get(index[key] ?? '') ?? null,
    loadById: (mapId) => docs.get(mapId) ?? null,
    create,
    game: boards,
  };
  return { docs, run, create, save };
}

export function freeBeside(world: ServerWorld) {
  return world.map.cells.find(
    (tile) =>
      getHexNeighbors(heroCellOf(world)!).some(
        (hex) => coordinateKey(hex) === coordinateKey(tile.coordinates),
      ) &&
      tokenIdOn(world.map, tile) === null &&
      tile.cellType === 'ground',
  )!;
}

export function place(world: ServerWorld, key: THexobjectKey, profileId?: string) {
  const tile = freeBeside(world);
  putTestToken(
    world.map,
    tile,
    HexObjectFactory.create(fixtureTokenId(key, tile.coordinates), key),
  );
  if (profileId)
    (tokenOn(world.map, tile) as { construction?: object }).construction = {
      ...(tokenOn(world.map, tile) as { construction?: object }).construction,
      delveProfileId: profileId,
    };
  exploreCells(world.map, tile.coordinates);
  return tile.coordinates;
}

export function entrance(world: ServerWorld, profileId: string) {
  const coordinates = place(world, HEXOBJECT_KEYS.CAVE_ENTRANCE, profileId);
  return { coordinates, id: delveEntranceId('silesia', coordinates) };
}

export function enterGateAt(run: TravelRun, coordinates: IHexCoordinates): TravelOutcome {
  return interact(run, {
    toolId: toolsOf(run.heroId)[0].id,
    targetId: tokenIdOn(run.world.map, { coordinates }) ?? 'missing',
    action: EHexActionType.ENTER,
  });
}

export function travel(run: TravelRun, coordinates: { columnIndex: number; rowIndex: number }) {
  if (!heroCellOf(run.world)) withTestHeroBack(run.world);
  const out = enterGateAt(run, coordinates);
  if (!out.ok) throw new Error(out.code);
  return out;
}

export function inside(profileId = NORTH) {
  const table = game();
  const gate = entrance(table.run.world, profileId);
  const out = travel(table.run, gate.coordinates);
  table.save(out.destination);
  const run: TravelRun = { ...table.run, world: out.destination, progress: out.progress };
  return { ...table, gate, out, run };
}

export const types = ({ events }: { events: { type: string }[] }) => events.map(({ type }) => type);

export function gateOf(world: ServerWorld, key: THexobjectKey) {
  const gate = world.map.cells.find((tile) => bottomTokenOn(world.map, tile)?.hexobjectKey === key);
  if (!gate) return place(world, key);
  if (concealedTokenOn(world.map, gate))
    applyEffectsCommand(
      { map: world.map, heroes: {} },
      {
        type: 'APPLY_EFFECTS',
        payload: { effects: [{ effectId: 'reveal-object', target: gate.coordinates }] },
      },
    );
  exploreCells(world.map, gate.coordinates);
  return gate.coordinates;
}

export function standBeside(world: ServerWorld, key: THexobjectKey) {
  const gate = gateOf(world, key);
  const near = new Set(getHexNeighbors(gate).map(coordinateKey));
  const tile = world.map.cells.find(
    (cell) =>
      near.has(coordinateKey(cell.coordinates)) &&
      tokenIdOn(world.map, cell) === null &&
      cell.cellType === 'ground',
  )!;
  teleportHero(world, { ...tile.coordinates });
  return gate;
}

type Table = ReturnType<typeof inside>;

export function through(
  { save, docs }: Pick<Table, 'save' | 'docs'>,
  run: TravelRun,
  key: THexobjectKey,
) {
  const out = travel(run, standBeside(run.world, key));
  for (const mapId of out.removed) docs.delete(mapId);
  if (!out.removed.includes(out.departed.map.id)) save(out.departed);
  save(out.destination);
  return {
    out,
    run: { ...run, world: out.destination, progress: out.progress, inventory: out.inventory },
  };
}

export function changeLevel(
  { save, docs }: Pick<Table, 'save' | 'docs'>,
  run: TravelRun,
  type: 'DESCEND_DELVE' | 'ASCEND_DELVE',
): TravelRun {
  const { world: departed, heroId, inventory, progress } = run;
  const outcome = executeDelveCommand(
    progress.delves,
    { type, payload: { heroId } },
    {
      dayId: 1,
      mapId: departed.map.id,
      secret: departed.worldSeed,
      profile: null,
      holdsLevel: (mapId) => docs.has(mapId),
    },
  );
  if (!outcome.ok || !outcome.entered) throw new Error('NO_LEVEL');
  const { record, fresh } = outcome.entered;
  const world = fresh
    ? createDelveWorld(record, heroId, inventory, run.game)
    : docs.get(currentLevelOf(record).mapId)!;
  departed.returnHex = heroCellOf(departed);
  withTestHeroBack(world);
  save(world);
  return {
    ...run,
    world,
    progress: { ...progress, delves: outcome.delves, presence: presenceOn(world) },
  };
}

export function rich(run: TravelRun): TravelRun {
  run.progress.knowledge.current = 50;
  return run;
}
