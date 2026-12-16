import { describe, expect, it } from 'vitest';
import {
  ORIGIN,
  RING_OF_TARGET,
  TARGET,
  fight,
  king,
  lootAt,
  pickAt,
  play,
  stepTo,
  warrior,
  won,
} from '../battle/collect-test-setup';
import { hexagonBoard } from '../battle/battle-test-setup';
import { normalizeTokenIds } from '../boards/token-ids-test-setup';
import {
  blockAround,
  chestScene,
  freeNeighbour,
  openAction,
  putObject,
  runOf,
} from '../chests/chest-test-setup';
import { inventoryWith } from '../quests/quest-test-setup';
import { seekerCollectStep, seekerOpenChest, seekerPickup } from '../quests/seeker-chest';
import { positionOf } from '../quests/quest-state';
import {
  chestTokenOf,
  followTruth,
  forkSeekerBoard,
  must,
  openChestOf,
  startQuest,
  withChestAt,
} from '../quests/seeker-test-setup';
import { seekerGround } from '../quests/seeker-board-tokens';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { fullBag } from '../trade/trade-test-setup';
import { actWorld } from '../world';
import { battleCentreOffset } from '../battle/hex-battle-geom';
import { axialToOffset } from '../utils/hex-utils';
import { teleportHero } from '../world/hero-presence-test-setup';
import { tokenIdOn } from '../world/token-commands';

const SEED = 'golden-3';

function worldRefusal(setup: (scene: ReturnType<typeof chestScene>) => void) {
  const scene = chestScene(SEED);
  setup(scene);
  return actWorld(runOf(scene.world), openAction(scene.chest)).events;
}

describe('CH-P0 payload snapshots: the whole open event and every refusal event, world chest', () => {
  it.skip('the full opening: CONTAINER_OPENED and WILL_SPENT', () => {
    const scene = chestScene(SEED);
    const outcome = actWorld(runOf(scene.world), openAction(scene.chest));
    if (!outcome.ok) throw new Error(outcome.code);
    expect(outcome.events.filter((event) => event.type === 'CONTAINER_OPENED')).toMatchSnapshot();
    expect(outcome.events.filter((event) => event.type === 'WILL_SPENT')).toMatchSnapshot();
  });

  it.skip('STANDING_ON_TARGET', () => {
    expect(
      worldRefusal((scene) => {
        const spot = freeNeighbour(scene.world, scene.chest);
        putObject(scene.world, spot, HEXOBJECT_KEYS.CHEST_OPEN);
        teleportHero(scene.world, { ...spot });
      }),
    ).toMatchSnapshot();
  });

  it.skip('CONTAINER_EMPTY', () => {
    expect(
      worldRefusal((scene) => putObject(scene.world, scene.chest, HEXOBJECT_KEYS.CHEST_OPEN)),
    ).toMatchSnapshot();
  });

  it.skip('NOT_ADJACENT (the world answers TOO_FAR before the rule is asked)', () => {
    const scene = chestScene(SEED);
    const far = scene.world.map.tiles.find(
      (tile) =>
        tile.terrain === 'ground' &&
        tokenIdOn(scene.world.map, tile) === null &&
        Math.abs(tile.coordinates.columnIndex - scene.entry.columnIndex) > 3,
    )!;
    putObject(scene.world, far.coordinates, HEXOBJECT_KEYS.CHEST);
    const outcome = actWorld(runOf(scene.world), openAction(far.coordinates));
    expect({ ok: outcome.ok, code: outcome.ok ? null : outcome.code }).toMatchSnapshot();
  });

  it.skip('NO_ROOM_FOR_LOOT', () => {
    expect(
      worldRefusal((scene) => blockAround(scene.world, scene.chest, scene.entry, 0)),
    ).toMatchSnapshot();
  });
});

const GRAVE_SECRET = { seed: SEED, mapId: 'test-map-8' };

function centred(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(centred);
  if (!value || typeof value !== 'object') return value;
  if ('columnIndex' in value && 'rowIndex' in value) return battleCentreOffset(value as never);
  if ('q' in value && 'r' in value && Object.keys(value).length === 2)
    return battleCentreOffset(axialToOffset(value as never));
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, centred(inner)]));
}

describe('CH-P0 payload snapshots: grave', () => {
  const lone = () => won([warrior('e1', TARGET)], { tokenSecret: GRAVE_SECRET });

  it('the full loot: CONTAINER_OPENED', () => {
    expect(normalizeTokenIds(centred(play(lone(), lootAt(TARGET)).events))).toMatchSnapshot();
  });

  it('the full loot of a boss grave with no room: CONTAINER_OPENED and ITEM_GRANTED', () => {
    const state = won([king('k1', TARGET)], {
      tokenSecret: GRAVE_SECRET,
      board: hexagonBoard(3, RING_OF_TARGET),
    });
    expect(normalizeTokenIds(centred(play(state, lootAt(TARGET)).events))).toMatchSnapshot();
  });

  it('every refusal: the BATTLE_REJECTED events', () => {
    const looted = play(lone(), lootAt(TARGET)).battle;
    const away = play(looted, stepTo(ORIGIN)).battle;
    const crowded = (enemy: ReturnType<typeof warrior>, bag?: ReturnType<typeof fullBag>) =>
      play(
        won([enemy], { tokenSecret: GRAVE_SECRET, board: hexagonBoard(3, RING_OF_TARGET) }),
        lootAt(TARGET),
        bag,
      ).events;
    expect(
      centred({
        STANDING_ON_TARGET: play(looted, lootAt(TARGET)).events,
        CONTAINER_EMPTY_NO_GRAVE: play(lone(), lootAt({ columnIndex: 9, rowIndex: 9 })).events,
        CONTAINER_EMPTY_EXAMINED: play(away, lootAt(TARGET)).events,
        NOT_ADJACENT: play(
          won([warrior('e1', { columnIndex: 11, rowIndex: 8 })], { tokenSecret: GRAVE_SECRET }),
          lootAt({ columnIndex: 11, rowIndex: 8 }),
        ).events,
        NO_ROOM_FOR_LOOT: crowded(warrior('e1', TARGET)),
        BAG_FULL: crowded(king('k1', TARGET) as never, fullBag()),
        WRONG_PHASE: play(
          fight([warrior('e1', TARGET), warrior('e2', { columnIndex: 12, rowIndex: 8 })]),
          lootAt(TARGET),
        ).events,
      }),
    ).toMatchSnapshot();
  });

  it.skip('the pickup event and its refusals', () => {
    const state = play(lone(), lootAt(TARGET)).battle;
    const stack = state.collect!.items[0];
    const away = play(state, stepTo(ORIGIN)).battle;
    expect(
      centred({
        LOOT_PICKED: play(state, pickAt(stack.hex)).events,
        NO_LOOT_THERE: play(state, pickAt({ columnIndex: 6, rowIndex: 8 })).events,
        NOT_ADJACENT: play(
          play(away, stepTo({ columnIndex: 8, rowIndex: 8 })).battle,
          pickAt(away.collect!.items[0].hex),
        ).events,
        BAG_FULL: play(state, pickAt(stack.hex), { ...fullBag(), capacityKg: 1000 }).events,
      }),
    ).toMatchSnapshot();
  });
});

describe('CH-P0 payload snapshots: quest chest', () => {
  function atChest(seed = SEED) {
    const state = startQuest('seeker-1', seed);
    return { state, end: followTruth(state, 10) };
  }

  it('the full opening: CONTAINER_OPENED', () => {
    const { state, end } = atChest();
    expect(must(openChestOf(state, end)).events).toMatchSnapshot();
  });

  it.skip('every refusal: the QUEST_REJECTED events', () => {
    const { state, end } = atChest();
    const before = forkSeekerBoard(state.board);
    const unopened = () => ({ ...state, board: forkSeekerBoard(before) });
    const opened = must(openChestOf(state, end));
    const noChest = structuredClone(end.run);
    noChest.chest = null;
    const far = withChestAt(before, end.run, state.run.start);
    const ended = structuredClone(end.run);
    ended.phase = 'ended';
    const away = must(
      seekerCollectStep(
        opened.progress,
        opened.run,
        end.run.path[end.run.path.length - 1].hex,
        state.board,
      ),
    );
    const crowded = () => ({
      ...forkSeekerBoard(before),
      floor: [positionOf(end.run), end.run.chest!.hex],
    });
    const lazyCrowded = crowded();
    delete chestTokenOf(lazyCrowded, end.run).container;
    const seeker3 = { inventory: inventoryWith({}), tableId: 'seeker-3-chest-loot' };
    expect({
      STANDING_ON_TARGET: openChestOf(state, opened).events,
      CONTAINER_EMPTY_EXAMINED: openChestOf(state, away).events,
      WRONG_PHASE: openChestOf(unopened(), { progress: end.progress, run: ended }).events,
      CONTAINER_EMPTY_NO_CHEST: openChestOf(unopened(), { progress: end.progress, run: noChest })
        .events,
      NOT_ADJACENT: openChestOf(
        { ...state, board: far.board },
        { progress: end.progress, run: far.run },
      ).events,
      NO_INVENTORY: seekerOpenChest(end.progress, end.run, unopened().board, {
        inventory: undefined,
        tableId: 'seeker-1-chest-loot',
      }).events,
      NO_ROOM_FOR_LOOT: seekerOpenChest(end.progress, end.run, lazyCrowded, {
        inventory: inventoryWith({}),
        tableId: 'cave-chest-loot',
      }).events,
      BAG_FULL: seekerOpenChest(end.progress, end.run, crowded(), {
        ...seeker3,
        inventory: fullBag(),
      }).events,
    }).toMatchSnapshot();
  });

  it.skip('the pickup event and its refusals', () => {
    const { state, end } = atChest();
    const opened = must(openChestOf(state, end));
    const { board } = state;
    const ground = seekerGround(board);
    const hex = ground[0].hex;
    expect({
      QUEST_LOOT_TAKEN: must(
        seekerPickup(opened.progress, opened.run, hex, inventoryWith({}), forkSeekerBoard(board)),
      ).events,
      WRONG_PHASE: seekerPickup(end.progress, end.run, hex, inventoryWith({}), board).events,
      NO_INVENTORY: seekerPickup(opened.progress, opened.run, hex, undefined, board).events,
      NO_LOOT_THERE_FAR: seekerPickup(
        opened.progress,
        opened.run,
        state.run.start,
        inventoryWith({}),
        board,
      ).events,
      BAG_FULL: seekerPickup(
        opened.progress,
        opened.run,
        hex,
        { ...fullBag(), capacityKg: 1000 },
        board,
      ).events,
    }).toMatchSnapshot();
  });
});
