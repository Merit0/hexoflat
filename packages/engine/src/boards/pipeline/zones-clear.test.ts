import { describe, expect, it } from 'vitest';
import { EHexCollision } from '../../abstraction/hexobject-abstraction';
import { DELVE_PROFILES } from '../../content/delves';
import { delveLevelBoard } from '../../delves/delve-levels';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { placedSquads, squadsSeeing } from '../../squads/squad-state';
import { squadVisionRange } from '../../squads/squad-vision';
import { coordinateKey, getHexNeighbors } from '../../utils/hex-utils';
import { isTerrainPassable } from '../terrain';
import { draftFrom, pieceContext } from './piece-test-setup';
import { checkZonesClear } from './pieces/zones-clear';
import { runBoardPipeline } from './run-board-pipeline';

const SEEDS = 500;
const { CAVE_EXIT, DELVE_DESCENT, DELVE_EXIT_PORTAL, LONE_SKELETON } = HEXOBJECT_KEYS;

describe('CHECKS:zones-clear', () => {
  it.each([2, 3, 4, 5] as const)(
    'checks a guard at column %s against arrival and both gates',
    (columnIndex) => {
      const draft = draftFrom(['. . . . . . . .']);
      const up = { columnIndex: 0, rowIndex: 0 };
      const down = { columnIndex: 7, rowIndex: 0 };
      draft.entryObject = CAVE_EXIT;
      draft.cellMap.set(up, { exists: true, hexobject: { hexobjectKey: CAVE_EXIT } });
      draft.cellMap.set(down, { exists: true, hexobject: { hexobjectKey: DELVE_DESCENT } });
      draft.trace.record(down, { stage: 'gates', pieceId: 'descent' });
      draft.cellMap.set(
        { columnIndex, rowIndex: 0 },
        { exists: true, hexobject: { hexobjectKey: LONE_SKELETON } },
      );
      expect(
        checkZonesClear.run(draft, { kind: 'zones-clear' }, pieceContext('zones-clear')).ok,
      ).toBe(columnIndex === 4);
    },
  );

  it.each(DELVE_PROFILES.map((profile) => [profile.id, profile] as const))(
    `REQ-DELVE-010 %s: ${SEEDS} cave and boss seeds keep every possible arrival and gate clear`,
    (_id, profile) => {
      for (const kind of ['cave', 'boss'] as const) {
        const { recipe, params } = delveLevelBoard(profile, kind);
        let overlappingZones = false;
        for (let index = 0; index < SEEDS; index++) {
          const seed = `zones-clear-${kind}-${index}`;
          const { map } = runBoardPipeline(recipe, { seed, params });
          const up = map.tiles.find(({ hexobject }) => hexobject?.hexobjectKey === CAVE_EXIT)!;
          const downKey = kind === 'boss' ? DELVE_EXIT_PORTAL : DELVE_DESCENT;
          const down = map.tiles.find(
            ({ hexobject, hiddenObject }) => (hiddenObject ?? hexobject)?.hexobjectKey === downKey,
          )!;
          const byHex = new Map(map.tiles.map((tile) => [coordinateKey(tile.coordinates), tile]));
          const arrivals = getHexNeighbors(up.coordinates).filter((at) => {
            const tile = byHex.get(coordinateKey(at));
            return (
              !!tile &&
              isTerrainPassable(tile.terrain) &&
              tile.hexobject?.collision !== EHexCollision.SOLID
            );
          });
          expect(arrivals.length, seed).toBeGreaterThan(0);
          for (const at of [up.coordinates, down.coordinates, ...arrivals]) {
            expect(squadsSeeing(map, at), seed).toEqual([]);
          }
          const groups = placedSquads(map);
          expect(groups.length, seed).toBe(kind === 'boss' ? 3 : 2);
          for (const { squad } of groups)
            expect(squadVisionRange(squad.creature.squad.members), seed).toBeGreaterThanOrEqual(1);
          overlappingZones ||= map.tiles.some(
            (tile) =>
              isTerrainPassable(tile.terrain) &&
              tile.hexobject?.collision !== EHexCollision.SOLID &&
              squadsSeeing(map, tile.coordinates).length > 1,
          );
        }
        expect(overlappingZones, `${profile.id}/${kind}`).toBe(true);
      }
    },
    120_000,
  );
});
