import { describe, expect, it } from 'vitest';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { delveProfileOf } from '../content/delves';
import { carriedDelveKey, grantDelveKey } from '../delves/delve-keys';
import { delveLevelBoard } from '../delves/delve-levels';
import { nominalActionWill } from '../delves/delve-will-budget';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { placedSquads } from '../squads/squad-state';
import { battleWorld } from './battle-world';
import {
  freeBeside,
  HERO,
  inside,
  rich,
  standBeside,
  through,
  types,
} from './delve-world-test-setup';
import { leaveBattleForCamp, leaveLostLevel, respawnWorld } from './respawn-world';
import { buildServerWorld, deserializeWorld, serializeWorld } from './server-world';
import { travelWorld, type TravelRun } from './travel';
import { actWorld } from './world-commands';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { withTestHeroBack } from './hero-presence-test-setup';
import { participantsOf, setHp } from '../battle/participants';

const { CHEST, CHEST_OPEN, CAVE_EXIT, DELVE_DESCENT, DELVE_KEY, HAND, LONE_SKELETON } =
  HEXOBJECT_KEYS;

function guardedCave() {
  const profile = delveProfileOf('silesia-cave-south');
  const table = inside(profile.id);
  const arrived = through(table, table.run, DELVE_DESCENT);
  const { recipe, params } = delveLevelBoard(profile, 'cave');
  const seed = 'delve-treasure';
  const built = runBoardPipeline(recipe, {
    boardId: recipe.id,
    seed,
    params: { ...params, chestChance: '1/1', guardedChestChance: '1/1' },
    game: testGame(),
  });
  const { mapId, locationKey } = arrived.run.world;
  const world = withTestHeroBack(
    buildServerWorld(
      { locationKey, mapId, worldSeed: seed, recipe, heroId: HERO, sight: NO_GEAR },
      built,
    ),
  );
  table.save(world);
  return { ...table, run: rich({ ...arrived.run, world }) };
}

function open(run: TravelRun, coordinates = standBeside(run.world, CHEST)) {
  return actWorld(run, {
    heroId: HERO,
    coordinates,
    actionType: EHexActionType.OPEN,
    toolKey: HAND,
    now: run.now,
  });
}

function victory(run: TravelRun) {
  const start = battleWorld(run, { kind: 'start', heroId: HERO });
  if (!start.ok) throw new Error(start.code);
  const battle = start.world.battle!;
  for (const creature of participantsOf(battle))
    if (creature.side === 'enemies') setHp(creature, 0);
  battle.outcome = 'victory';
  battle.phase = 'ended';
  const won = battleWorld({ ...run, ...start }, { kind: 'close', heroId: HERO });
  if (!won.ok) throw new Error(won.code);
  return { ...run, ...won };
}

function withKey(run: TravelRun, mapId: string) {
  const draft = { current: run.inventory, events: [] };
  expect(grantDelveKey(draft, mapId)).toBe(true);
  return { ...run, inventory: draft.current };
}

describe('delve chest and descent', () => {
  it.skip('REQ-DELVE-013 OPEN starts one battle with every linked guard and grants the key only on OPEN after victory', () => {
    const { run } = guardedCave();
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
    const guards = placedSquads(run.world.map).filter(
      ({ squad }) => squad.creature.guards === tokenIdOn(run.world.map, chest)!,
    );
    expect(guards).toHaveLength(2);
    const attack = open(run);
    if (!attack.ok) throw new Error(attack.code);
    const requested = attack.events.filter(({ type }) => type === 'BATTLE_REQUESTED');
    expect(requested).toHaveLength(1);
    expect(requested[0].payload).toMatchObject({ squadIds: guards.map(({ squad }) => squad.id) });
    expect(types(attack)).not.toContain('CONTAINER_OPENED');
    expect(attack.progress.knowledge.current).toBe(run.progress.knowledge.current);
    expect(carriedDelveKey(attack.inventory, run.world.mapId)).toBeUndefined();

    const won = victory({ ...run, ...attack });
    const opened = open(won);
    if (!opened.ok) throw new Error(opened.code);
    expect(types(opened)).toContain('CONTAINER_OPENED');
    expect(carriedDelveKey(opened.inventory, run.world.mapId)?.key).toBe(DELVE_KEY);
    expect(opened.world.heroCoordinates).toEqual(at);
    expect(opened.progress.knowledge.current).toBe(
      won.progress.knowledge.current - nominalActionWill(CHEST, EHexActionType.OPEN),
    );
    expect(
      opened.world.map.tiles.find(
        (tile) => tokenOn(opened.world.map, tile)?.hexobjectKey === CHEST_OPEN,
      )?.coordinates,
    ).toEqual(at);
    expect(open({ ...won, ...opened }, at).ok).toBe(false);
  });

  it.skip('REQ-DELVE-014 the reloaded descent accepts only its carried key and uses it only on successful travel', () => {
    const { run } = guardedCave();
    run.world = withTestHeroBack(deserializeWorld(serializeWorld(run.world), run.now, testGame()));
    const stale = withKey(run, 'another-cave');
    const via = { kind: 'gate', coordinates: standBeside(run.world, DELVE_DESCENT) } as const;
    expect(travelWorld(stale, via)).toMatchObject({ ok: false, code: 'DELVE_KEY_REQUIRED' });
    const ready = withKey(stale, run.world.mapId);
    expect(
      travelWorld(
        {
          ...ready,
          progress: { ...ready.progress, knowledge: { ...ready.progress.knowledge, current: 0 } },
        },
        via,
      ).ok,
    ).toBe(false);
    expect(carriedDelveKey(ready.inventory, run.world.mapId)).toBeDefined();
    const down = travelWorld(ready, via);
    if (!down.ok) throw new Error(down.code);
    expect(down.events.find(({ type }) => type === 'EFFECT_APPLIED')?.payload).toMatchObject({
      effectId: 'unlock',
      target: via.coordinates,
    });
    expect(down.progress.knowledge.current).toBe(ready.progress.knowledge.current - 2);
    expect(carriedDelveKey(down.inventory, run.world.mapId)).toBeUndefined();
    expect(carriedDelveKey(down.inventory, 'another-cave')).toBeDefined();
  });

  it.skip('REQ-DELVE-014 closing by retreat, death, flee or level loss removes the keys for that delve', () => {
    for (const reason of ['retreat', 'death', 'flee', 'lost'] as const) {
      const table = guardedCave();
      const run = withKey(withKey(table.run, 'another-cave'), table.run.world.mapId);
      const mapId = run.world.mapId;
      const bag = run.inventory.bag.findIndex((cell) => cell?.delveMapId === mapId);
      run.inventory.stash.cells[0] = run.inventory.bag[bag];
      run.inventory.bag[bag] = null;
      const up = () => through(table, through(table, run, CAVE_EXIT).run, CAVE_EXIT).out;
      const closed =
        reason === 'retreat'
          ? up()
          : reason === 'death'
            ? respawnWorld(run)
            : reason === 'flee'
              ? leaveBattleForCamp(run, 'FLEE')
              : leaveLostLevel(run.progress, table.docs.get('camping-1')!, run.inventory);
      if (!('inventory' in closed)) throw new Error(closed.code);
      expect(closed.inventory.stash.cells[0], reason).toBeNull();
      expect(carriedDelveKey(closed.inventory, 'another-cave'), reason).toBeDefined();
    }
  });
});
