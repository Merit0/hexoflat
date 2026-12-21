import { restoreTestWorldBattle } from './battle-world-test-setup';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import type { BattleCreatureView, BattleLayoutInput, BattleState } from '../battle/battle-state';
import type { Vector } from '../battle/battlefield-setup';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { normalizeTokenIds } from '../boards/token-ids-test-setup';
import { delveProfileOf } from '../content/delves';
import { delveLevelBoard } from '../delves/delve-levels';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState } from '../inventory/inventory-state';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { squadFieldSeed } from '../squads/squad-battle';
import { engagedSquads, placedSquads, type PlacedSquad } from '../squads/squad-state';
import { HERO, hexAction, squadWorld } from '../squads/squad-test-setup';
import { sha256Hex } from '../utils/hash/sha256';
import { boardFieldSchema } from '../boards/board-field';
import { fieldBoulders, fieldLooks } from '../battle/battle-test-setup';
import { battleWorld, serverBattleView } from './battle-world';
import { freeBeside, inside, rich, standBeside, through } from './delve-world-test-setup';
import {
  buildServerWorld,
  deserializeWorld,
  serializeWorld,
  type ServerWorld,
} from './server-world';
import type { TravelRun } from './travel';
import { actWorld, stepWorld } from './world-commands';
import { battleStableKey } from '../battle/hex-battle-geom';
import { parseCoordinateKey } from '../boards/board-cell-map';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';
import { withTestHeroBack } from './hero-presence-test-setup';
import { projectBattleForViewer } from '../battle/projection';

const { CHEST, DELVE_DESCENT, HAND, LONE_SKELETON, SKELETON_PACK } = HEXOBJECT_KEYS;

function runOn(world: ServerWorld): TravelRun {
  const progress = emptyProgressState(HERO);
  progress.knowledge.current = 50;
  return {
    world,
    progress,
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now: 1_000,
    loadStored: () => null,
    loadById: () => null,
    create: (key) => createServerWorld(key, `fresh-${key}`, 'placement', HERO, NO_GEAR, testGame()),
    game: testGame(),
  };
}

function singleSquad(): TravelRun {
  const heroAt = { columnIndex: 3, rowIndex: 4 };
  const squadAt = { columnIndex: 4, rowIndex: 4 };
  const state = squadWorld({ squads: [{ key: SKELETON_PACK, at: squadAt }], hero: heroAt });
  hexAction(state, EHexActionType.ATTACK, squadAt);
  const world: ServerWorld = {
    ...createServerWorld('cave', 'placement-single', 'placement-single', HERO, NO_GEAR, testGame()),
    map: state.map,
    heroCoordinates: { ...heroAt },
    engagement: state.engagement ?? null,
  };
  return runOn(world);
}

function chestGuards(): TravelRun {
  const profile = delveProfileOf('silesia-cave-south');
  const table = inside(profile.id);
  const arrived = through(table, table.run, DELVE_DESCENT);
  const { recipe, params } = delveLevelBoard(profile, 'cave');
  const seed = 'placement-guards';
  const { mapId, locationKey } = arrived.run.world;
  const built = runBoardPipeline(recipe, {
    boardId: mapId,
    seed,
    params: { ...params, chestChance: '1/1', guardedChestChance: '1/1' },
    game: testGame(),
  });
  const world = buildServerWorld(
    { locationKey, mapId, worldSeed: seed, recipe, heroId: HERO, sight: NO_GEAR },
    built,
  );
  const run = rich({ ...arrived.run, world });
  const at = standBeside(run.world, CHEST);
  const chest = run.world.map.tiles.find(
    (tile) => tokenOn(run.world.map, tile)?.hexobjectKey === CHEST,
  )!;
  const spare = freeBeside(run.world);
  putTestToken(
    run.world.map,
    spare,
    HexObjectFactory.create(fixtureTokenId(LONE_SKELETON, spare.coordinates), LONE_SKELETON, {
      guards: tokenIdOn(run.world.map, chest)!,
    }),
  );
  run.world = withTestHeroBack(deserializeWorld(serializeWorld(run.world), run.now, testGame()));
  const opened = actWorld(run, {
    heroId: HERO,
    coordinates: at,
    actionType: EHexActionType.OPEN,
    toolKey: HAND,
    now: run.now,
  });
  if (!opened.ok) throw new Error(opened.code);
  return { ...run, ...opened };
}

function severalZones(): TravelRun {
  const start = { columnIndex: 1, rowIndex: 4 };
  const overlap = { columnIndex: 2, rowIndex: 4 };
  const state = squadWorld({
    hero: start,
    hidden: [
      { columnIndex: 3, rowIndex: 2 },
      { columnIndex: 3, rowIndex: 6 },
    ],
    squads: [
      { key: SKELETON_PACK, at: { columnIndex: 3, rowIndex: 2 } },
      { key: LONE_SKELETON, at: { columnIndex: 3, rowIndex: 6 } },
    ],
  });
  for (const { squad } of placedSquads(state.map)) squad.creature.squad.watcher = true;
  const world = createServerWorld(
    'cave',
    'placement-zones',
    'placement-zones',
    HERO,
    NO_GEAR,
    testGame(),
  );
  world.map = state.map;
  teleportHero(world, { ...start });
  const run = runOn(world);
  const stepped = stepWorld(run, overlap);
  if (!stepped.ok) throw new Error(stepped.code);
  return { ...run, ...stepped };
}

interface Placement {
  battleId: string;
  biome: string;
  seed: string;
  direction: Vector;
  ambush: boolean;
  layout: BattleLayoutInput;
}

function summary({ battleId, biome, seed, direction, ambush, layout }: Placement) {
  const field = boardFieldSchema.parse(layout.field);
  const cells = Object.entries(fieldLooks(field))
    .map(([key, terrain]) => [battleStableKey(parseCoordinateKey(key)), terrain])
    .sort(([a], [b]) => a.localeCompare(b));
  return {
    battleId,
    biome,
    seed,
    direction,
    ambush,
    advantage: layout.advantage,
    cells: cells.length,
    board: sha256Hex(JSON.stringify(cells)),
    boulders: fieldBoulders(field).map(({ id, pos }) => `${id}@${battleStableKey(pos)}`),
    creatures: (layout.creatures as BattleCreatureView[]).map(
      ({ id, side, kind, pos }) => `${side}:${kind}:${id}@${battleStableKey(pos)}`,
    ),
  };
}

function started(run: TravelRun) {
  const outcome = battleWorld(run, { kind: 'start', heroId: run.heroId });
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome;
}

function fieldSeedOf(groups: readonly PlacedSquad[]): string {
  return squadFieldSeed(groups);
}

function serverPlacement(battle: BattleState, groups: readonly PlacedSquad[]): Placement {
  const { biome, direction, ambush } = battle.placement!;
  const { field, creatures, advantage } = projectBattleForViewer(battle, 'heroes');
  return {
    battleId: groups.map(({ squad }) => `${squad.id}#${squad.creature.attempts ?? 0}`).join('+'),
    biome,
    seed: fieldSeedOf(groups),
    direction,
    ambush,
    layout: { id: battle.id, seed: battle.seed, field, creatures, advantage },
  };
}

const SCENARIOS = [
  ['a single squad', singleSquad],
  ['chest guards', chestGuards],
  ['several zones at once', severalZones],
] as const;

describe('REQ-BT-01 battle start placement', () => {
  it.skip.each(SCENARIOS)(
    'the server places %s as the web did before T4a @needs-tokens:squads',
    (_name, scenario) => {
      const run = scenario();
      const groups = engagedSquads(run.world.map, run.world.engagement!)!;
      const outcome = started(run);
      const battle = outcome.world.battle!;
      expect(summary(normalizeTokenIds(serverPlacement(battle, groups)))).toMatchSnapshot();
      const [step] = outcome.steps;
      expect(step.battle!.placement).toEqual({ biome: battle.placement!.biome });
      expect(step.battle!.creatures.map(({ id, pos }) => ({ id, pos }))).toEqual(
        projectBattleForViewer(battle, 'heroes').creatures.map(({ id, pos }) => ({ id, pos })),
      );
    },
  );

  it.skip.each(SCENARIOS)(
    'a reload of %s serves the placement of the start @needs-tokens:squads',
    (_name, scenario) => {
      const { world, steps } = started(scenario());
      const reloaded = restoreTestWorldBattle(
        world,
        deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world))), 2_000, testGame()),
      );
      expect(reloaded.battle!.placement).toEqual(world.battle!.placement);
      expect(serverBattleView(reloaded)!.placement).toEqual(steps[0].battle!.placement);
      reloaded.battle!.placement = undefined;
      expect(serverBattleView(reloaded)!.placement).toEqual(steps[0].battle!.placement);
    },
  );
});
