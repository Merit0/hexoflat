import { beforeEach, describe, expect, it } from 'vitest';
import { ref } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { testItemToken } from '@hexoflat/engine/tokens/item-token-test-setup';
import { createKnowledgeState } from '@hexoflat/engine/knowledge/state';
import { HexMapBuilder } from '@hexoflat/engine/map/builders/hex-map-builder';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS as K } from '@hexoflat/engine/registry/hexobjects-registry';
import { i18n } from '@/i18n';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useMovePreview } from './use-move-preview';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';

const HERO_AT = { columnIndex: 1, rowIndex: 1 };
const NEAR = { columnIndex: 1, rowIndex: 0 };
const FAR = { columnIndex: 1, rowIndex: 3 };

function setup(will: number, locationKey: 'silesia' | 'camping' = 'silesia', heroSteps = 0) {
  const world = useWorldMapStore();
  const hero = useHeroStore();
  const map = new HexMapBuilder(testGame()).name('effort-preview').width(4).height(5).build();
  for (const tile of map.tiles) tile.isRevealed = true;
  world.map = map;
  world.currentLocationKey = locationKey;
  world.currentMapId = 'effort-preview';
  hero.hero.id = 'hero-1';
  hero.hero.setSteps(heroSteps);
  hero.heroCoordinates = { ...HERO_AT };
  hero.knowledge = { ...createKnowledgeState('hero-1'), current: will };
  const tileAt = (at: IHexCoordinates) =>
    map.tiles.find(
      ({ coordinates }) =>
        coordinates.columnIndex === at.columnIndex && coordinates.rowIndex === at.rowIndex,
    );
  const hovered = ref<IHexCoordinates>(NEAR);
  const preview = useMovePreview({ hoveredTileCoord: hovered, getTileByCoord: tileAt });
  const look = (at: IHexCoordinates) => {
    hovered.value = at;
    return { reachable: preview.reachable.value, effort: preview.effort.value };
  };
  return {
    hero,
    look,
    put: (at: IHexCoordinates, key: typeof K.TREE) => {
      putTestToken(map, tileAt(at)!, HexObjectFactory.create(fixtureTokenId(key, at), key));
    },
  };
}

describe('the move preview at zero Will', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    i18n.global.locale.value = 'en';
  });

  it('an adjacent free hex is reachable by effort, a farther hex is not reachable', () => {
    const { look } = setup(0);
    expect(look(NEAR)).toEqual({ reachable: true, effort: true });
    expect(look(FAR)).toEqual({ reachable: false, effort: false });
  });

  it('with one Will the adjacent hex is a plain step', () => {
    const { look } = setup(1);
    expect(look(NEAR)).toEqual({ reachable: true, effort: false });
    expect(look(FAR)).toEqual({ reachable: false, effort: false });
  });

  it('steps in the camp stay plain', () => {
    const { look } = setup(0, 'camping', 100);
    expect(look(NEAR)).toEqual({ reachable: true, effort: false });
    expect(look(FAR)).toEqual({ reachable: true, effort: false });
  });

  it('a hex with an object offers no effort step', () => {
    const { look, put } = setup(0);
    put(NEAR, K.TREE);
    expect(look(NEAR)).toEqual({ reachable: false, effort: false });
  });

  it('a free Smart Step stays a plain step', () => {
    const { hero, look } = setup(0);
    hero.paidSteps = 4;
    useHeroInventoryStore().items = [
      {
        id: 'smart-step',
        key: 'shield',
        type: EHexobjectGroup.EQUIPMENT,
        amount: 1,
        isNew: false,
        slotKey: 'eq:shield',
        token: {
          ...testItemToken('hero-1', 'smart-step', 'shield')!,
          attributes: [{ key: 'smart-step', value: 5 }],
        },
      },
    ];
    expect(look(NEAR)).toEqual({ reachable: true, effort: false });
  });

  it.each([
    ['a novice scout, one step of range', 0],
    ['a scout with two steps of range', 100],
  ])('a long route at zero Will asks for Will: %s', async (_name, heroSteps) => {
    const { hero } = setup(0, 'silesia', heroSteps);
    expect(await hero.moveHeroTo(FAR)).toBe(false);
    expect(useHeroToolStore().actionMessage).toBe(
      'Will required. Without Will — one step per example',
    );
    expect(useHeroToolStore().actionMessageIcon).toBe('will');
    expect(hero.heroCoordinates).toEqual(HERO_AT);
  });

  it('a long route with one Will left is short of Will', async () => {
    const { hero } = setup(1, 'silesia', 100);
    expect(await hero.moveHeroTo(FAR)).toBe(false);
    expect(useHeroToolStore().actionMessage).toBe('Not enough Will');
  });

  it.each([
    ['with Will', 50, 'silesia'],
    ['in the camp', 0, 'camping'],
  ] as const)('a hex out of scout range is too far %s', async (_name, will, locationKey) => {
    const { hero } = setup(will, locationKey);
    expect(await hero.moveHeroTo(FAR)).toBe(false);
    expect(useHeroToolStore().actionMessage).toBe('Too far, or the way is blocked');
  });

  it('a hex with no way to it is too far, also at zero Will', async () => {
    const { hero, put } = setup(0);
    for (const columnIndex of [0, 1, 2, 3]) put({ columnIndex, rowIndex: 3 }, K.TREE);
    const behind = { columnIndex: 1, rowIndex: 4 };
    expect(await hero.moveHeroTo(behind)).toBe(false);
    expect(useHeroToolStore().actionMessage).toBe('Too far, or the way is blocked');
  });
});
