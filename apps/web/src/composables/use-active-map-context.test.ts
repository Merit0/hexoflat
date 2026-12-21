import { showFakeHeroAt } from '@/test-support/fake-session';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS as K } from '@hexoflat/engine/registry/hexobjects-registry';
import type { QuestProjection } from '@hexoflat/engine/quests/projection';
import { questExitHex } from '@hexoflat/engine/quests/treasure-field';
import { createTreasureField } from '@hexoflat/engine/quests/treasure-field-test-setup';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useBattleStore } from '@/stores/battle-store';
import { questRun } from '@/services/quests/quest-run-projection';
import { useActiveMapContext } from './use-active-map-context';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken, testBoard, testCell } from '@hexoflat/engine/world/game-boards-test-setup';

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
  showFakeHeroAt(worldPosition);
});
afterEach(() => {
  questRun.value = null;
});

describe('the active map context', () => {
  it('REQ-WB-1c-01 projects the active world position', () => {
    useWorldMapStore().currentMapId = 'world-instance';

    const context = useActiveMapContext();

    expect(context.value).toEqual({
      kind: 'world',
      mapId: 'world-instance',
      heroPosition: worldPosition,
    });
  });

  it('REQ-WB-1c-02 omits hover lookup even with a revealed world token', () => {
    const world = useWorldMapStore();
    const map = testBoard();
    const tile = testCell();
    tile.coordinates = worldPosition;
    tile.isRevealed = true;
    putTestToken(map, tile, HexObjectFactory.create(fixtureTokenId(K.TREE, worldPosition), K.TREE));
    map.tiles = [tile];
    world.map = map;

    const context = useActiveMapContext();

    expect(context.value).not.toHaveProperty('objectAt');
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
    const quest = context.value;
    assert(quest.kind === 'quest');
    expect(quest.objectAt(run.position)).toBeNull();
    expect(quest.objectAt(exit)?.hexobjectKey).toBe(K.CAMPING_ENTRANCE);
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
    expect(context.value).not.toHaveProperty('objectAt');
    battle.projection = null;
    expect(context.value.heroPosition).toBeNull();
    battle.deploy = null;
    expect(context.value.kind).toBe('quest');
  });
});
