import { heroCellOf } from '../world/hero-presence';
import { isExplored, exploreBoard } from '../world/exploration-test-setup';
import { reloadedWorld } from '../world/saved-board-test-setup';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { installQuestEntrances } from './world-entrances';
import { ALL_QUESTS } from './all-quests';
import { questPlacementMaps } from './world-entrances';
import { planAccept, planAbandon } from './quest-log';
import { progressStateSchema } from '../aggregates/progress-state';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { testGame, putTestToken } from '../world/game-boards-test-setup';
import { tokenIdOn, tokenOn } from '../world/token-commands';
import { createServerWorld, teleportHero } from '../world/hero-presence-test-setup';

function setup() {
  const world = createServerWorld('silesia', 'silesia-map', 'seed', 'hero', NO_GEAR, testGame());
  const progress = emptyProgressState('hero');
  progress.quests.active.push({ questId: 'seeker-1', progress: 0, state: 'active' });
  return { world, progress };
}

describe('fresh placement on each activation', () => {
  it.each(['seeker-1', 'seeker-2', 'seeker-3'])(
    '%s draws new empty hexes and preserves each placement after reload',
    (questId) => {
      let { world } = setup();
      let progress = emptyProgressState('hero');
      progress.quests.done = { 'seeker-1': 1, 'seeker-2': 1 };
      const selected = new Set<string>();
      for (let activation = 1; activation <= 12; activation++) {
        progress.knowledge.current = 50;
        const accepted = planAccept(progress, undefined, questId, {
          catalogue: ALL_QUESTS,
          atBoard: true,
        });
        if (!accepted.ok) throw new Error(accepted.reason);
        progress = progressStateSchema.parse(JSON.parse(JSON.stringify(accepted.progress)));
        expect(progress.quests.placementActivations?.[questId]).toBe(activation);
        const occupied = new Set(
          world.map.cells
            .filter((tile) => tokenOn(world.map, tile))
            .map((tile) => coordinateKey(tile.coordinates)),
        );
        const heroBefore = structuredClone(heroCellOf(world));
        installQuestEntrances(world, progress);
        const marker = world.map.cells.find(
          (tile) => (tokenIdOn(world.map, tile) ?? undefined) === world.questEntrances?.[questId],
        )!;
        expect(occupied.has(coordinateKey(marker.coordinates))).toBe(false);
        expect(heroCellOf(world)).toEqual(heroBefore);
        selected.add(coordinateKey(marker.coordinates));
        world = reloadedWorld(world);
        installQuestEntrances(world, progress);
        expect(
          world.map.cells.find(
            (tile) => (tokenIdOn(world.map, tile) ?? undefined) === world.questEntrances?.[questId],
          )?.coordinates,
        ).toEqual(marker.coordinates);
        const abandoned = planAbandon(progress, undefined, questId);
        if (!abandoned.ok) throw new Error(abandoned.reason);
        progress = abandoned.progress;
        installQuestEntrances(world, progress);
      }
      expect(selected.size).toBeGreaterThan(1);
    },
  );
});

describe('Treasure Seeker world entrance', () => {
  it('uses quest configuration to place and open the same token on another map', () => {
    const { progress } = setup();
    const world = createServerWorld(
      'silesia-north',
      'north-map',
      'seed',
      'hero',
      NO_GEAR,
      testGame(),
    );
    const catalogue = {
      ...ALL_QUESTS,
      'seeker-1': {
        ...ALL_QUESTS['seeker-1'],
        locations: ['silesia-north' as const],
        mapObjectPlacement: {
          targetMap: 'silesia-north' as const,
          objectKey: HEXOBJECT_KEYS.TREASURE_MAP,
          strategy: 'random-empty' as const,
        },
      },
    };
    expect(questPlacementMaps(progress, catalogue)).toEqual(['silesia-north']);
    const unrelated = setup().world;
    installQuestEntrances(unrelated, progress, catalogue);
    expect(Object.keys(unrelated.questEntrances ?? {}).length > 0).toBe(false);
    installQuestEntrances(world, progress, catalogue);
    const marker = world.map.cells.find(
      (tile) => (tokenIdOn(world.map, tile) ?? undefined) === world.questEntrances?.['seeker-1'],
    )!;
    expect(marker).toBeDefined();
    progress.quests.active = [];
    installQuestEntrances(world, progress, catalogue);
    expect(Object.keys(world.questEntrances ?? {}).length > 0).toBe(false);
  });

  it('keeps the selected coordinate stable across reconciliation and identical seeded worlds', () => {
    const first = setup();
    const second = setup();
    installQuestEntrances(first.world, first.progress);
    installQuestEntrances(second.world, second.progress);
    const selected = first.world.map.cells.find(
      (tile) =>
        (tokenIdOn(first.world.map, tile) ?? undefined) ===
        first.world.questEntrances?.['seeker-1'],
    )!;
    expect(
      second.world.map.cells.find(
        (tile) =>
          (tokenIdOn(second.world.map, tile) ?? undefined) ===
          second.world.questEntrances?.['seeker-1'],
      )?.coordinates,
    ).toEqual(selected.coordinates);
    teleportHero(first.world, getHexNeighbors(selected.coordinates)[0]);
    installQuestEntrances(first.world, first.progress);
    expect(
      first.world.map.cells.find(
        (tile) =>
          (tokenIdOn(first.world.map, tile) ?? undefined) ===
          first.world.questEntrances?.['seeker-1'],
      )?.coordinates,
    ).toEqual(selected.coordinates);
  });

  it.skip('places one map on an empty hex, preserves fog, persists and removes it after abandonment @needs-tokens:drawn', () => {
    const { world, progress } = setup();
    const occupied = world.map.cells
      .filter((tile) => tokenOn(world.map, tile))
      .map((tile) => coordinateKey(tile.coordinates));
    const fog = world.map.cells.map((tile) => isExplored(world.map, tile.coordinates));
    installQuestEntrances(world, progress);
    installQuestEntrances(world, progress);
    const markers = world.map.cells.filter(
      (tile) => tokenOn(world.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.TREASURE_MAP,
    );
    expect(markers).toHaveLength(1);
    expect(occupied).not.toContain(coordinateKey(markers[0].coordinates));
    expect(world.map.cells.map((tile) => isExplored(world.map, tile.coordinates))).toEqual(fog);
    const restored = reloadedWorld(world);
    expect(
      restored.map.cells.find(
        (tile) =>
          (tokenIdOn(restored.map, tile) ?? undefined) === restored.questEntrances?.['seeker-1'],
      ),
    ).toBeDefined();
    progress.quests.active = [];
    installQuestEntrances(restored, progress);
    expect(Object.keys(restored.questEntrances ?? {}).length > 0).toBe(false);
  });
});

describe('quest entrance saved ownership', () => {
  it('preserves stable generic object identities across world hydration', () => {
    const { world, progress } = setup();
    installQuestEntrances(world, progress);
    const objectId = world.questEntrances!['seeker-1'];
    const marker = world.map.cells.find(
      (tile) => (tokenIdOn(world.map, tile) ?? undefined) === objectId,
    )!;
    const placed = tokenOn(world.map, marker)!;
    putTestToken(world.map, marker, { ...placed, id: 'stable-placement-id' });
    world.questEntrances!['seeker-1'] = 'stable-placement-id';
    const restored = reloadedWorld(world);
    installQuestEntrances(restored, progress);
    expect(restored.questEntrances!['seeker-1']).toBe('stable-placement-id');
    expect(
      restored.map.cells.filter(
        (tile) => tokenOn(restored.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.TREASURE_MAP,
      ),
    ).toHaveLength(1);
  });
});

describe('quest entrance access', () => {
  it('reports a change only when a marker is placed or removed', () => {
    const { world, progress } = setup();
    expect(installQuestEntrances(world, progress)).toBe(true);
    expect(installQuestEntrances(world, progress)).toBe(false);
    progress.quests.active = [];
    expect(installQuestEntrances(world, progress)).toBe(true);
    expect(installQuestEntrances(world, progress)).toBe(false);
  });

  it('shows a newly accepted map immediately on a fully explored world', () => {
    const { world, progress } = setup();
    exploreBoard(world.map);
    installQuestEntrances(world, progress);
    const marker = world.map.cells.find(
      (tile) => (tokenIdOn(world.map, tile) ?? undefined) === world.questEntrances?.['seeker-1'],
    );
    expect(isExplored(world.map, marker!.coordinates)).toBe(true);
  });
});
