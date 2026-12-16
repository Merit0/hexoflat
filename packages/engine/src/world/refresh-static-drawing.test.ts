import { describe, expect, it } from 'vitest';
import { hashStaticDrawing } from '../boards/drawing-hash';
import { isTerrainPassable } from '../boards/terrain';
import { BOARD_TABLE_RULES } from '../content/board-rules.content';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { hasOutdatedDrawing, rebuildOutdatedDrawing } from './refresh-static-drawing';
import { type ServerWorld } from './server-world';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';
import { tokenIdOn } from './token-commands';
import { servedTop } from './served-tile-test-setup';

const HERO = 'hero-redrawn';

function savedSilesia(drawingHash: string | null = 'drawn-before'): ServerWorld {
  const world = createServerWorld(
    'silesia',
    'silesia-map',
    'expedition-seed',
    HERO,
    NO_GEAR,
    testGame(),
  );
  return {
    ...world,
    descriptor: { kind: 'STATIC', id: 'silesia', drawingHash: drawingHash ?? undefined },
  };
}

const exitsOf = (world: ServerWorld) =>
  world.map.tiles.filter((tile) => tile.exit).map((tile) => tile.exit);

const openGround = (world: ServerWorld, entryKey: string) =>
  world.map.tiles.find(
    (tile) =>
      !tile.exit &&
      tokenIdOn(world.map, tile) === null &&
      !tile.movementBlocked &&
      isTerrainPassable(tile.terrain) &&
      coordinateKey(tile.coordinates) !== entryKey,
  )!.coordinates;

describe('REQ-BOARD-012 a drawn board saved from an older drawing', () => {
  it('REQ-BOARD-012 keeps a board saved from the current drawing', () => {
    const current = createServerWorld(
      'silesia',
      'silesia-map',
      'expedition-seed',
      HERO,
      NO_GEAR,
      testGame(),
    );
    expect(hasOutdatedDrawing(current)).toBe(false);
    expect(rebuildOutdatedDrawing(current, HERO, NO_GEAR, testGame())).toBeNull();
  });

  it('REQ-BOARD-012 keeps a board whose descriptor has no drawing hash', () => {
    expect(rebuildOutdatedDrawing(savedSilesia(null), HERO, NO_GEAR, testGame())).toBeNull();
  });

  it('REQ-BOARD-012 sets the board up again from the current drawing on the same map', () => {
    const saved = savedSilesia();
    const fresh = createServerWorld(
      'silesia',
      'silesia-map',
      'expedition-seed',
      HERO,
      NO_GEAR,
      testGame(),
    );
    saved.map.tiles.forEach((tile) => {
      if (tile.exit) tile.exit = undefined;
    });
    const spot = openGround(saved, coordinateKey(saved.heroCoordinates!));
    putTestToken(
      saved.map,
      saved.map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(spot))!,
      HexObjectFactory.create(fixtureTokenId(HEXOBJECT_KEYS.COINS, spot), HEXOBJECT_KEYS.COINS),
    );

    const rebuilt = rebuildOutdatedDrawing(saved, HERO, NO_GEAR, testGame())!;

    expect(rebuilt.mapId).toBe('silesia-map');
    expect(rebuilt.worldSeed).toBe(saved.worldSeed);
    expect(rebuilt.descriptor).toEqual({
      kind: 'STATIC',
      id: 'silesia',
      drawingHash: hashStaticDrawing(SILESIA_BOARD),
    });
    expect(exitsOf(rebuilt)).toHaveLength(8);
    expect(exitsOf(rebuilt)).toEqual(exitsOf(fresh));
    expect(rebuilt.map.toJSON().tiles.map((tile) => servedTop(tile)?.hexobjectKey)).toEqual(
      fresh.map.toJSON().tiles.map((tile) => servedTop(tile)?.hexobjectKey),
    );
    expect(hasOutdatedDrawing(rebuilt)).toBe(false);
  });

  it('REQ-BOARD-012 leaves the hero on their hex when it is still open ground', () => {
    const saved = savedSilesia();
    const stays = openGround(saved, coordinateKey(saved.heroCoordinates!));
    teleportHero(saved, { ...stays });

    const rebuilt = rebuildOutdatedDrawing(saved, HERO, NO_GEAR, testGame())!;

    expect(rebuilt.heroCoordinates).toEqual(stays);
    const tile = rebuilt.map.tiles.find(
      (candidate) => coordinateKey(candidate.coordinates) === coordinateKey(stays),
    )!;
    expect(tile.isRevealed).toBe(true);
  });

  it('REQ-BOARD-012 moves the hero to the entry when their hex is no longer open ground', () => {
    const saved = savedSilesia();
    const entry = { ...saved.heroCoordinates! };
    const blocked = saved.map.tiles.find((tile) => !isTerrainPassable(tile.terrain))!;
    teleportHero(saved, { ...blocked.coordinates });

    expect(rebuildOutdatedDrawing(saved, HERO, NO_GEAR, testGame())!.heroCoordinates).toEqual(
      entry,
    );
  });

  it('REQ-BOARD-012 waits while a battle or an engagement is open on the board', () => {
    const saved = savedSilesia();
    const battle = { ...saved, battle: {} as ServerWorld['battle'] };
    const engagement = { ...saved, engagement: {} as ServerWorld['engagement'] };

    expect(rebuildOutdatedDrawing(battle, HERO, NO_GEAR, testGame())).toBeNull();
    expect(rebuildOutdatedDrawing(engagement, HERO, NO_GEAR, testGame())).toBeNull();
  });

  it('REQ-BOARD-012 has a table rule', () => {
    expect(BOARD_TABLE_RULES.redrawn).toBe(
      'When a drawn board is redrawn, set it up again from the new drawing on the next visit; the hero keeps their hex if it is still open ground.',
    );
  });
});
