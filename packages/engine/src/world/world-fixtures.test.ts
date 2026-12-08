import { describe, expect, it } from 'vitest';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { hexDistance } from '../utils/hex-utils';
import { createServerWorld } from './open-board';
import { applyWorldFixture, worldFixtureSchema } from './world-fixtures';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from './game-boards-test-setup';
import { tokenOn } from './token-commands';
import { teleportHero } from './hero-presence-test-setup';

describe('world fixtures', () => {
  it('places an object on a free hex next to the hero and reports the changed tile', () => {
    const world = createServerWorld('camping', 'map-1', 'seed', 'hero-1', NO_GEAR, testGame());
    const placed = applyWorldFixture(world, {
      kind: 'place-hexobject',
      key: HEXOBJECT_KEYS.HEALTH_BOTTLE,
    })!;
    expect(hexDistance(placed.coordinates, world.heroCoordinates!)).toBe(1);
    expect(placed.tileDiffs).toHaveLength(1);
    const tile = world.map.tiles.find(
      (t) =>
        t.coordinates.columnIndex === placed.coordinates.columnIndex &&
        t.coordinates.rowIndex === placed.coordinates.rowIndex,
    );
    expect((tile ? tokenOn(world.map, tile) : undefined)?.hexobjectKey).toBe(
      HEXOBJECT_KEYS.HEALTH_BOTTLE,
    );
  });

  it('does nothing for a hero who stands nowhere', () => {
    const world = createServerWorld('camping', 'map-1', 'seed', 'hero-1', NO_GEAR, testGame());
    teleportHero(world, null);
    expect(
      applyWorldFixture(world, { kind: 'place-hexobject', key: HEXOBJECT_KEYS.HEALTH_BOTTLE }),
    ).toBeNull();
  });

  it('refuses an unknown object key and extra fields', () => {
    expect(worldFixtureSchema.safeParse({ kind: 'place-hexobject', key: 'nope' }).success).toBe(
      false,
    );
    expect(
      worldFixtureSchema.safeParse({
        kind: 'place-hexobject',
        key: HEXOBJECT_KEYS.HAND,
        extra: 1,
      }).success,
    ).toBe(false);
  });
});
