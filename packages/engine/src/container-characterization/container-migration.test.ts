import { worldDropContext } from '../world/server-world';
import { describe, expect, it } from 'vitest';
import { actWorld, deserializeWorld, serializeWorld } from '../world';
import { chestScene, openAction, runOf, tileOf } from '../chests/chest-test-setup';
import { rollChestLoot } from '../chests/plan-chest-loot';
import { createChestContainers } from '../chests/create-chest-containers';
import { king, lootAt, play, TARGET, warrior, won } from '../battle/collect-test-setup';
import {
  chestTokenOf,
  followTruth,
  forkSeekerBoard,
  must,
  openChestOf,
  startQuest,
} from '../quests/seeker-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { GOLDEN_SEEDS } from './golden-setup';
import { testGame } from '../world/game-boards-test-setup';
import { tokenOn } from '../world/token-commands';
import {
  readTestBattle,
  reloadedBattle,
  snapshotTestBattle,
} from '../battle/battle-entry-test-setup';

function tokenAt(world: Parameters<typeof tileOf>[0], at: Parameters<typeof tileOf>[1]) {
  return tokenOn(world.map, tileOf(world, at));
}

function worldPayload(withContainer: boolean, seed: string) {
  const scene = chestScene(seed);
  if (withContainer)
    createChestContainers(scene.world.map, {
      seed: scene.world.worldSeed,
      sourceId: scene.world.mapId,
      dropContext: worldDropContext(scene.world),
    });
  const stored = tokenAt(scene.world, scene.chest)!.container;
  const outcome = actWorld(runOf(scene.world), openAction(scene.chest));
  if (!outcome.ok) throw new Error(outcome.code);
  return {
    scene,
    stored,
    payload: outcome.events.find((event) => event.type === 'CONTAINER_OPENED')!.payload,
  };
}

describe('CH-P6 a save made before the container opens with the loot a fresh one gives', () => {
  it.skip.each(GOLDEN_SEEDS)(
    'world chest, seed %s: old save (no container) = fresh container',
    (seed) => {
      const old = worldPayload(false, seed);
      expect(old.stored).toBeUndefined();
      const fresh = worldPayload(true, seed);
      expect(fresh.stored?.status).toBe('full');
      expect(fresh.payload).toEqual(old.payload);
    },
  );

  it.each(GOLDEN_SEEDS)('grave, seed %s: old battle (no container) = fresh container', (seed) => {
    for (const make of [() => warrior('e1', TARGET), () => king('e1', TARGET)]) {
      const fresh = won([make()], { seed });
      expect(fresh.collect!.graves[0].container?.status).toBe('full');
      const oldJson = snapshotTestBattle(fresh);
      delete oldJson.collect!.graves[0].container;
      const old = readTestBattle(oldJson);
      expect(old.collect!.graves[0].container).toBeUndefined();
      const a = play(fresh, lootAt(TARGET));
      const b = play(old, lootAt(TARGET));
      expect(b.events).toEqual(a.events);
      expect(b.battle.collect!.items).toEqual(a.battle.collect!.items);
    }
  });

  it.skip.each(GOLDEN_SEEDS)(
    'quest chest, seed %s: a lazy roll matches the stored container',
    (seed) => {
      const state = startQuest('seeker-1', seed);
      const end = followTruth(state, 10);
      expect(chestTokenOf(state.board, end.run).container?.status).toBe('full');
      const old = { ...state, board: forkSeekerBoard(state.board) };
      delete chestTokenOf(old.board, end.run).container;
      expect(chestTokenOf(old.board, end.run).container).toBeUndefined();
      const a = must(openChestOf(state, end));
      const b = must(openChestOf(old, end));
      expect(b.events).toEqual(a.events);
    },
  );

  it.skip('a standalone quest run without a container rolls lazily', () => {
    const state = startQuest('seeker-1', 'golden-1');
    const end = followTruth(state, 10);
    const bare = { ...state, board: forkSeekerBoard(state.board) };
    delete chestTokenOf(bare.board, end.run).container;
    expect(must(openChestOf(bare, end)).events).toEqual(must(openChestOf(state, end)).events);
  });
});

describe('CH-P6 the generated cave', () => {
  it.skip.each(GOLDEN_SEEDS)(
    'seed %s: the created contents equal what the opening would roll',
    (seed) => {
      const { world } = chestScene(seed);
      const chests = world.map.tiles.filter(
        (tile) =>
          tokenOn(world.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CHEST &&
          tokenOn(world.map, tile)!.container,
      );
      expect(chests.length).toBeGreaterThan(0);
      for (const tile of chests) {
        const lazy = [
          rollChestLoot(world.map, tile, {
            seed: world.worldSeed,
            sourceId: world.mapId,
            dropContext: worldDropContext(world),
          }),
        ];
        expect(tokenOn(world.map, tile)!.container!.contents).toEqual(lazy);
      }
    },
  );
});

describe('CH-P6 serialization keeps contents and status', () => {
  it.skip('world: a full chest and the emptied open chest survive a save and load', () => {
    const { scene } = worldPayload(true, 'golden-4');
    const opened = tokenAt(scene.world, scene.chest)!;
    expect(opened.hexobjectKey).toBe(HEXOBJECT_KEYS.CHEST_OPEN);
    expect(opened.container).toMatchObject({ status: 'empty', contents: [] });
    const loaded = deserializeWorld(
      JSON.parse(JSON.stringify(serializeWorld(scene.world))),
      1_000,
      testGame(),
    );
    expect(tokenAt(loaded, scene.chest)!.container).toEqual(opened.container);

    const fresh = chestScene('golden-5');
    createChestContainers(fresh.world.map, {
      seed: fresh.world.worldSeed,
      sourceId: fresh.world.mapId,
      dropContext: worldDropContext(fresh.world),
    });
    const full = tokenAt(fresh.world, fresh.chest)!.container!;
    expect(full.status).toBe('full');
    expect(full.contents!.length).toBe(1);
    const back = deserializeWorld(
      JSON.parse(JSON.stringify(serializeWorld(fresh.world))),
      1_000,
      testGame(),
    );
    expect(tokenAt(back, fresh.chest)!.container).toEqual(full);
  });

  it('grave: contents and status survive a save and load, before and after looting', () => {
    const fresh = won([king('e1', TARGET)], { seed: 'golden-6' });
    const roundTrip = (state: typeof fresh) => reloadedBattle(state);
    const before = fresh.collect!.graves[0].container!;
    expect(before.contents!.flat().length).toBeGreaterThan(0);
    expect(roundTrip(fresh).collect!.graves[0].container).toEqual(before);
    const looted = play(fresh, lootAt(TARGET)).battle;
    expect(looted.collect!.graves[0].container).toMatchObject({ status: 'empty', contents: [] });
    expect(roundTrip(looted).collect!.graves[0].container).toEqual(
      looted.collect!.graves[0].container,
    );
  });

  it.skip('quest chest: contents and status survive a save and load, before and after OPEN', () => {
    const state = startQuest('seeker-1', 'golden-7');
    const end = followTruth(state, 10);
    const before = chestTokenOf(state.board, end.run).container!;
    expect(before.contents![0].length).toBeGreaterThan(0);
    expect(chestTokenOf(forkSeekerBoard(state.board), end.run).container).toEqual(before);
    const opened = must(openChestOf(state, end)).run;
    const emptied = chestTokenOf(state.board, opened).container;
    expect(emptied).toMatchObject({ status: 'empty', contents: [] });
    expect(chestTokenOf(forkSeekerBoard(state.board), opened).container).toEqual(emptied);
  });
});
