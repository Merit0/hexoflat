import { isExplored } from '../../world/exploration-test-setup';
import { reloadedWorld } from '../../world/saved-board-test-setup';
import { coordinateKey } from '../../utils/hex-utils';
import { describe, expect, it } from 'vitest';
import { EHexobjectGroup, type THexobject } from '../../abstraction/hexobject-abstraction';
import type HexMapModel from '../../map/models/hex-map-model';
import type { LocationKey } from '../../registry/location-key';
import { sha256Hex } from '../../utils/hash/sha256';
import { createServerWorld } from '../../world/hero-presence-test-setup';
import { NO_GEAR } from '../../world/hero-sight-test-setup';
import { testGame } from '../../world/game-boards-test-setup';
import { tokenOn } from '../../world/token-commands';

const STATIC_BOARDS: readonly LocationKey[] = [
  'camping',
  'silesia',
  'silesia-north',
  'silesia-west',
  'silesia-east',
  'silesia-south',
  'aurora',
];

function overridesOf(hexobject: THexobject): string {
  if (hexobject.groupType === EHexobjectGroup.RESOURCE)
    return ` regrowMs=${hexobject.resource.regrowMs}`;
  if (hexobject.groupType === EHexobjectGroup.CONSTRUCTION && hexobject.construction.delveProfileId)
    return ` delveProfileId=${hexobject.construction.delveProfileId}`;
  return '';
}

function boardTokens(map: HexMapModel) {
  const placed = map.cells.flatMap((tile) => {
    const hexobject = tokenOn(map, tile);
    return hexobject ? [{ tile, hexobject }] : [];
  });
  const tokens = placed.map(
    ({ tile, hexobject }) =>
      `${coordinateKey(tile.coordinates)} ${hexobject.hexobjectKey}${overridesOf(hexobject)}`,
  );
  const shown = placed.map(({ tile, hexobject }) => {
    const object = Object.fromEntries(
      Object.entries(hexobject).filter(([field]) => field !== 'id'),
    );
    return { at: tile.coordinates, revealed: isExplored(map, tile.coordinates), object };
  });
  return { tokens, objectsHash: sha256Hex(JSON.stringify(shown)) };
}

describe('STATIC-BOARD:tokens a static board built from an empty save', () => {
  it.skip.each(STATIC_BOARDS)(
    'STATIC-BOARD:tokens %s shows the same tokens as before S2 @needs-tokens:drawn',
    (key) => {
      const world = createServerWorld(key, `${key}-map`, 'seed', 'hero-1', NO_GEAR, testGame());
      expect(boardTokens(world.map)).toMatchSnapshot();
    },
  );

  it.skip.each(STATIC_BOARDS)(
    'STATIC-BOARD:tokens %s shows the same tokens after a reload @needs-tokens:drawn',
    (key) => {
      const world = createServerWorld(key, `${key}-map`, 'seed', 'hero-1', NO_GEAR, testGame());
      const loaded = reloadedWorld(world);
      expect(boardTokens(loaded.map)).toEqual(boardTokens(world.map));
    },
  );
});
