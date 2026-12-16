import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { toRaw } from 'vue';
import HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS as K } from '@hexoflat/engine/registry/hexobjects-registry';
import type { QuestProjection } from '@hexoflat/engine/quests/projection';
import { questExitHex } from '@hexoflat/engine/quests/treasure-field';
import { createTreasureField } from '@hexoflat/engine/quests/treasure-field-test-setup';
import { axialToOffset, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useBattleStore } from '@/stores/battle-store';
import { questRun } from '@/services/quests/quest-run-projection';
import { useActiveMapContext } from './use-active-map-context';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken, testCell, testTokens } from '@hexoflat/engine/world/game-boards-test-setup';

const worldPosition = { columnIndex: 2, rowIndex: 3 };

function startQuest(): QuestProjection {
  const { start } = createTreasureField('active-map-context');
  return {
    offerId: 'seeker-1',
    phase: 'walking',
    outcome: null,
    start,
    position: start,
    path: [],
    opened: [],
    hintHex: null,
    chest: null,
    stepCost: 1,
    backCost: 3,
  };
}

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  questRun.value = null;
  useHeroStore().heroCoordinates = worldPosition;
});
afterEach(() => {
  questRun.value = null;
});

describe('the active map context', () => {
  it('exposes only revealed objects and follows world object replacement', () => {
    const world = useWorldMapStore();
    const map = testTokens().adopt(new HexMapModel());
    const tile = testCell(map);
    tile.coordinates = worldPosition;
    putTestToken(map, tile, HexObjectFactory.create(fixtureTokenId(K.TREE, worldPosition), K.TREE));
    map.tiles = [tile];
    world.map = map;
    world.currentMapId = 'world-instance';
    const context = useActiveMapContext();
    expect(context.value).toMatchObject({
      kind: 'world',
      mapId: 'world-instance',
      heroPosition: worldPosition,
    });
    expect(context.value.objectAt(worldPosition)).toBeNull();
    world.map.tiles[0].isRevealed = true;
    expect(context.value.objectAt(worldPosition)?.hexobjectKey).toBe(K.TREE);
    putTestToken(
      toRaw(world.map) as HexMapModel,
      toRaw(world.map.tiles[0]) as HexTileModel,
      HexObjectFactory.create(fixtureTokenId(K.ROCK, worldPosition), K.ROCK),
    );
    expect(context.value.objectAt(worldPosition)?.hexobjectKey).toBe(K.ROCK);
    expect(context.value.objectAt(getHexNeighbors(worldPosition)[0])).toBeNull();
  });

  it('isolates quest floor and portal objects from the saved world and restores world on exit', () => {
    const context = useActiveMapContext();
    const run = startQuest();
    const exit = questExitHex(run.start);
    questRun.value = {
      ...run,
      board: {
        mapId: 'seeker:test-visit',
        floor: [run.start],
        border: [{ hex: exit, objectKey: K.CAMPING_ENTRANCE }],
        exit,
      },
    };
    expect(context.value).toMatchObject({
      kind: 'quest',
      mapId: 'seeker:test-visit',
      heroPosition: run.position,
    });
    expect(context.value.objectAt(run.position)).toBeNull();
    expect(context.value.objectAt(exit)?.hexobjectKey).toBe(K.CAMPING_ENTRANCE);
    const next = getHexNeighbors(run.position)[0];
    questRun.value = { ...questRun.value, position: next };
    expect(context.value.heroPosition).toEqual(next);
    questRun.value = null;
    expect(context.value.kind).toBe('world');
    expect(context.value.heroPosition).toEqual(worldPosition);
  });

  it('gives battle priority and the controlled hero position on the battle frame without world fallback', () => {
    questRun.value = startQuest();
    const battle = useBattleStore();
    battle.deploy = { biome: 'crypt' } as NonNullable<typeof battle.deploy>;
    battle.localHeroIds = ['local'];
    battle.projection = {
      creatures: [
        { id: 'enemy', side: 'enemies', pos: { columnIndex: 10, rowIndex: 7 } },
        { id: 'other', side: 'heroes', pos: { columnIndex: 12, rowIndex: 7 } },
        { id: 'local', side: 'heroes', pos: { columnIndex: 13, rowIndex: 9 } },
      ],
    } as NonNullable<typeof battle.projection>;
    const context = useActiveMapContext();
    expect(context.value.kind).toBe('battle');
    expect(context.value.heroPosition).toEqual({ columnIndex: 13, rowIndex: 9 });
    expect(context.value.objectAt(worldPosition)).toBeNull();
    battle.projection = null;
    expect(context.value.heroPosition).toBeNull();
    battle.deploy = null;
    expect(context.value.kind).toBe('quest');
  });
});
