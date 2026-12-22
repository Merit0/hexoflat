import { describe, expect, it } from 'vitest';
import { emptyProgressState, progressStateSchema } from '../aggregates/progress-state';
import { isTerrainPassable } from '../boards/terrain';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors, hexDistance } from '../utils/hex-utils';
import { sha256Hex } from '../utils/hash/sha256';
import { ALL_QUESTS } from './all-quests';
import { seekerBoardView } from './seeker-board';
import { projectQuestRunDoc } from './projection';
import { planAccept } from './quest-log';
import { parseQuestRunDoc } from './seeker-commands';
import { executeTestQuestRunCommand } from './seeker-entrance-setup';
import { installQuestEntrances, questEntranceFor } from './world-entrances';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from '../world/game-boards-test-setup';
import { createServerWorld, teleportHero } from '../world/hero-presence-test-setup';
import { emptyInventoryState } from '../inventory/inventory-state';
import { tokenIdOn } from '../world/token-commands';

function besideMarker(activation = 1) {
  const world = createServerWorld('silesia', 'silesia-map', 'seed', 'hero', NO_GEAR, testGame());
  let progress = emptyProgressState('hero');
  for (let i = 0; i < activation; i += 1) {
    progress.knowledge.current = 50;
    const accepted = planAccept(progress, undefined, 'seeker-1', {
      catalogue: ALL_QUESTS,
      atBoard: true,
    });
    if (!accepted.ok) throw new Error(accepted.reason);
    progress = progressStateSchema.parse(JSON.parse(JSON.stringify(accepted.progress)));
    if (i < activation - 1) progress.quests.active = [];
  }
  installQuestEntrances(world, progress);
  const marker = world.map.cells.find(
    (tile) => (tokenIdOn(world.map, tile) ?? undefined) === world.questEntrances?.['seeker-1'],
  )!;
  marker.isRevealed = true;
  const free = new Set(
    world.map.cells
      .filter((tile) => tokenIdOn(world.map, tile) === null && isTerrainPassable(tile.cellType))
      .map((tile) => coordinateKey(tile.coordinates)),
  );
  teleportHero(
    world,
    getHexNeighbors(marker.coordinates).find((hex) => free.has(coordinateKey(hex))),
  );
  return { world, progress, marker };
}

function enter(activation = 1) {
  const setup = besideMarker(activation);
  const entered = executeTestQuestRunCommand({
    progress: setup.progress,
    doc: null,
    entrance: questEntranceFor(setup.world, 'seeker-1'),
    newSeed: () => `quest-${activation}`,
    command: { type: 'QUEST_ENTER', payload: { heroId: 'hero', questId: 'seeker-1' } },
  });
  if (!entered.ok) throw new Error(entered.code);
  return { ...setup, entered };
}

describe('Treasure Seeker field cloned from the origin map', () => {
  it('copies every tile and its terrain of the origin map and no hexobject', () => {
    const { world, marker } = besideMarker();
    const field = questEntranceFor(world, 'seeker-1')!.field;
    expect(field.origin).toBe('silesia');
    expect(
      field.tiles.map(({ hex, terrain }) => [coordinateKey(hex), terrain ?? 'ground']),
    ).toEqual(world.map.cells.map((tile) => [coordinateKey(tile.coordinates), tile.cellType]));
    expect(field.exit).toEqual(marker.coordinates);
    expect(JSON.stringify(field)).not.toContain('hexobject');
  });

  it('puts the camping door on the marker hex and the hero where he stood', () => {
    const { world, marker, entered } = enter();
    const run = entered.doc!.run;
    expect(run.start).toEqual(world.heroCoordinates);
    const view = projectQuestRunDoc(entered.doc!);
    expect(view.position).toEqual(world.heroCoordinates);
    expect(view.board?.exit).toEqual(marker.coordinates);
    expect(view.board?.border).toEqual([
      { hex: marker.coordinates, objectKey: HEXOBJECT_KEYS.CAMPING_ENTRANCE },
    ]);
    expect(view.chest).toBeNull();
    expect(view.collect).toBeNull();
  });

  it('starts the trail beside the hero and keeps it on walkable ground of the origin map', () => {
    for (let activation = 1; activation <= 12; activation += 1) {
      const { world, entered } = enter(activation);
      const run = entered.doc!.run;
      const board = seekerBoardView(entered.doc!.board);
      const walkable = new Set(
        world.map.cells
          .filter((tile) => isTerrainPassable(tile.cellType))
          .map((tile) => coordinateKey(tile.coordinates)),
      );
      expect(hexDistance(run.trail[0], run.start)).toBe(1);
      for (const hex of [...run.trail, run.chestHex]) {
        expect(walkable.has(coordinateKey(hex))).toBe(true);
        expect(coordinateKey(hex)).not.toBe(coordinateKey(board.exit));
      }
    }
  });

  it('shows the impassable terrain of the origin map on the quest field', () => {
    const { world, entered } = enter();
    const terrain = projectQuestRunDoc(entered.doc!).board?.terrain ?? [];
    const blocked = world.map.cells.filter((tile) => !isTerrainPassable(tile.cellType));
    expect(blocked.length).toBeGreaterThan(0);
    expect(terrain.map(({ hex, terrain: kind }) => [coordinateKey(hex), kind])).toEqual(
      blocked.map((tile) => [coordinateKey(tile.coordinates), tile.cellType]),
    );
  });

  it('keeps the cloned field through a save and load of the run document', () => {
    const { entered } = enter();
    const restored = parseQuestRunDoc(JSON.stringify(entered.doc));
    expect(restored.board).toEqual(entered.doc!.board);
  });

  it('rejects a run document without a visit board', () => {
    const { entered } = enter();
    const { run, camp } = entered.doc!;
    expect(() => parseQuestRunDoc(JSON.stringify({ run, camp }))).toThrow(
      expect.objectContaining({ code: 'SAVE_FORMAT_UNSUPPORTED' }),
    );
  });

  it('refuses the quest without charging anything when no trail fits around the hero', () => {
    const { world, progress } = besideMarker();
    const entrance = questEntranceFor(world, 'seeker-1')!;
    const cramped = {
      ...entrance,
      field: {
        ...entrance.field,
        tiles: entrance.field.tiles.filter(({ hex }) => hexDistance(hex, entrance.start) <= 1),
      },
    };
    const refused = executeTestQuestRunCommand({
      progress,
      doc: null,
      entrance: cramped,
      newSeed: () => 'cramped',
      command: { type: 'QUEST_ENTER', payload: { heroId: 'hero', questId: 'seeker-1' } },
    });
    expect(refused).toMatchObject({ ok: false, code: 'NO_ROOM_FOR_TRAIL' });
  });
});

it.skip('records the world entrance, solved trail, reload and chest opening', () => {
  const { entered } = enter();
  const entrance = projectQuestRunDoc(entered.doc!);
  let current = entered;
  const heroId = 'hero';
  for (const hex of entered.doc!.run.trail) {
    const step = executeTestQuestRunCommand({
      progress: current.progress,
      doc: current.doc,
      entrance: null,
      newSeed: () => 'unused',
      command: { type: 'QUEST_STEP', payload: { heroId, hex } },
    });
    if (!step.ok) throw new Error(step.code);
    current = step;
  }
  const doc = parseQuestRunDoc(JSON.stringify(current.doc));
  const atChest = projectQuestRunDoc(doc);
  expect(atChest).toEqual(projectQuestRunDoc(current.doc!));
  const opened = executeTestQuestRunCommand({
    progress: current.progress,
    doc,
    entrance: null,
    inventory: emptyInventoryState(heroId),
    newSeed: () => 'unused',
    command: { type: 'QUEST_OPEN_CHEST', payload: { heroId } },
  });
  if (!opened.ok) throw new Error(opened.code);
  const collecting = projectQuestRunDoc(opened.doc!);
  expect(collecting.chest?.empty).toBe(true);
  expect({
    entrance: projectionDigest(entrance),
    floor: entrance.board?.floor.length,
    terrain: entrance.board?.terrain?.length,
    start: entrance.start,
    exit: entrance.board?.exit,
    path: atChest.path,
    chest: atChest.chest,
    atChest: projectionDigest(atChest),
    collecting: projectionDigest(collecting),
  }).toMatchSnapshot();
});

function projectionDigest(projection: ReturnType<typeof projectQuestRunDoc>) {
  return sha256Hex(
    JSON.stringify({
      ...projection,
      board: { ...projection.board, mapId: 'treasure-seeker-map' },
    }),
  );
}
