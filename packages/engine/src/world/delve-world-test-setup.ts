import { vi } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { DELVE_PROFILES } from '../content/delves';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { grantDelveKey } from '../delves/delve-keys';
import { currentLevelOf, delveEntranceId } from '../delves/delve-record';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { applyEffectsCommand } from '../effects/apply-effects';
import { emptyInventoryState } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { type ServerWorld } from './server-world';
import { createServerWorld } from './open-board';
import { travelWorld, type TravelRun } from './travel';
import { battleWorld } from './battle-world';
import { actWorld } from './world-commands';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { drawnTokenId } from '../boards/token-ids';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { coveredOrTopTokenOn, tokenOn } from './token-commands';
import {
  createServerWorldWithoutHero,
  standTestHeroBack,
  teleportHero,
} from './hero-presence-test-setup';
import { participantsOf, setHp } from '../battle/participants';

export const HERO = 'hero-1';
export const SEED = 'seed';
export const [NORTH, WEST] = DELVE_PROFILES.map(({ id }) => id);

export function game() {
  const docs = new Map<string, ServerWorld>();
  const index: Partial<Record<LocationKey, string>> = {};
  const save = (world: ServerWorld) => {
    docs.set(world.mapId, world);
    index[world.locationKey] = world.mapId;
  };
  save(createServerWorldWithoutHero('camping', 'camping-1', SEED, HERO, NO_GEAR, testGame()));
  save(createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame()));
  const create = vi.fn((key: LocationKey) =>
    createServerWorldWithoutHero(key, `fresh-${key}`, SEED, HERO, NO_GEAR, testGame()),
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
    game: testGame(),
  };
  return { docs, run, create, save };
}

export function freeBeside(world: ServerWorld) {
  return world.map.tiles.find(
    (tile) =>
      getHexNeighbors(world.heroCoordinates!).some(
        (hex) => coordinateKey(hex) === coordinateKey(tile.coordinates),
      ) &&
      tile.tokenId === null &&
      tile.terrain === 'ground',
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
  tile.isRevealed = true;
  return tile.coordinates;
}

export function entrance(world: ServerWorld, profileId: string) {
  const coordinates = place(world, HEXOBJECT_KEYS.CAVE_ENTRANCE, profileId);
  return { coordinates, id: delveEntranceId('silesia', coordinates) };
}

export function travel(run: TravelRun, coordinates: { columnIndex: number; rowIndex: number }) {
  standTestHeroBack(run.world, run.heroId);
  const out = travelWorld(run, { kind: 'gate', coordinates });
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
  const gate = world.map.tiles.find(
    (tile) => coveredOrTopTokenOn(world.map, tile)?.hexobjectKey === key,
  )!;
  if (gate.coveredTokenId !== null)
    applyEffectsCommand(
      { map: world.map, heroes: {} },
      {
        type: 'APPLY_EFFECTS',
        payload: { effects: [{ effectId: 'reveal-object', target: gate.coordinates }] },
      },
    );
  gate.isRevealed = true;
  return gate.coordinates;
}

export function standBeside(world: ServerWorld, key: THexobjectKey) {
  const gate = gateOf(world, key);
  const near = new Set(getHexNeighbors(gate).map(coordinateKey));
  const tile = world.map.tiles.find(
    ({ coordinates, tokenId, terrain }) =>
      near.has(coordinateKey(coordinates)) && tokenId === null && terrain === 'ground',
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
  const coordinates = standBeside(run.world, key);
  const gateTile = run.world.map.tiles.find((tile) => tile.coordinates === coordinates);
  const gate = gateTile ? tokenOn(run.world.map, gateTile) : undefined;
  const draft = { current: run.inventory, events: [] };
  if (
    key === HEXOBJECT_KEYS.DELVE_DESCENT &&
    gate?.groupType === EHexobjectGroup.CONSTRUCTION &&
    gate.construction.isLocked
  )
    grantDelveKey(draft, run.world.mapId);
  const out = travel({ ...run, inventory: draft.current }, coordinates);
  for (const mapId of out.removed) docs.delete(mapId);
  if (!out.removed.includes(out.departed.mapId)) save(out.departed);
  save(out.destination);
  return {
    out,
    run: { ...run, world: out.destination, progress: out.progress, inventory: out.inventory },
  };
}

export function rich(run: TravelRun): TravelRun {
  run.progress.knowledge.current = 50;
  return run;
}

export function bossVictory() {
  const table = inside('silesia-cave-south');
  let { run } = table;
  while (currentLevelOf(run.progress.delves!.records[table.gate.id]).kind !== 'boss')
    ({ run } = through(table, rich(run), HEXOBJECT_KEYS.DELVE_DESCENT));
  const at = standBeside(run.world, HEXOBJECT_KEYS.BONE_COURT);
  const attack = actWorld(run, {
    heroId: HERO,
    coordinates: at,
    actionType: EHexActionType.ATTACK,
    toolKey: HEXOBJECT_KEYS.HAND,
    now: run.now,
  });
  if (!attack.ok) throw new Error(attack.code);
  const started = battleWorld({ ...run, ...attack }, { kind: 'start', heroId: HERO });
  if (!started.ok) throw new Error(started.code);
  const battle = started.world.battle!;
  for (const creature of participantsOf(battle))
    if (creature.side === 'enemies') setHp(creature, 0);
  battle.outcome = 'victory';
  battle.phase = 'ended';
  const closed = battleWorld({ ...run, ...started }, { kind: 'close', heroId: HERO });
  if (!closed.ok) throw new Error(closed.code);
  return { table, run: { ...run, ...closed } as TravelRun };
}
