import { describe, expect, it } from 'vitest';
import { MapRegistry } from '../registry/world-map-registry';
import { CONTENT } from '../content/content-map';
import { locationDropContext } from '../registry/location-drop-context';
import { EDimension } from './dimensions';
import { tokenOn } from '../world/token-commands';

// Existing legal foreign placements and source selection must survive the relation wiring.
describe('D4 existing world relations', () => {
  it.skip('the cave uses Earth terrain and a chest with its Underworld creatures and gate @needs-tokens:drawn', () => {
    const { map } = MapRegistry.get('cave').create({
      boardId: 'test',
      seed: 'd4-characterization',
    });
    const foreign = [
      ...new Set(
        map.cells.flatMap((tile) => {
          const hexobject = tokenOn(map, tile);
          return hexobject && CONTENT[hexobject.hexobjectKey].dimension !== EDimension.UNDERWORLD
            ? [hexobject.hexobjectKey]
            : [];
        }),
      ),
    ].sort();
    expect(foreign).toEqual(['chest', 'boulder']);
  });

  it.each(['camping', 'silesia', 'silesia-north'] as const)(
    '%s retains Earth source scope',
    (key) => {
      expect(locationDropContext(key)).toEqual({ tokenType: 'idol', mapTier: 1 });
    },
  );
});
