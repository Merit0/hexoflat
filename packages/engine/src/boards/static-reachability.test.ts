import { describe, expect, it } from 'vitest';
import { getMeta } from '../content/content-accessors';
import { walledForBoardWalk } from '../content/squad-keys';
import { EHexActionType } from '../enums/hex-action-type';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { MapRegistry } from '../registry/world-map-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { mustBeReachable } from './board-reachability';
import { isTerrainPassable } from './terrain';
import { testGame } from '../world/game-boards-test-setup';

const BOARDS = [
  'camping',
  'silesia',
  'silesia-north',
  'silesia-west',
  'silesia-east',
  'silesia-south',
] as const;

function canBeCutAway(tile: HexTileModel): boolean {
  const key = tile.hexobject?.hexobjectKey;
  return !!key && !!getMeta(key).actions?.[EHexActionType.CUT];
}

function staysClosed(tile: HexTileModel): boolean {
  if (!isTerrainPassable(tile.terrain)) return true;
  const key = tile.hexobject?.hexobjectKey;
  return !!key && walledForBoardWalk(key) && !canBeCutAway(tile);
}

function stoodOn(tiles: HexTileModel[], start: HexTileModel): Set<string> {
  const byKey = new Map(tiles.map((tile) => [coordinateKey(tile.coordinates), tile]));
  const reached = new Set<string>();
  const queue = start.hexobject ? getHexNeighbors(start.coordinates) : [start.coordinates];
  while (queue.length) {
    const here = queue.pop()!;
    const key = coordinateKey(here);
    const tile = byKey.get(key);
    if (!tile || reached.has(key) || staysClosed(tile)) continue;
    reached.add(key);
    queue.push(...getHexNeighbors(here));
  }
  return reached;
}

function boardOf(key: (typeof BOARDS)[number]) {
  const definition = MapRegistry.get(key);
  const { tiles } = definition.create({ boardId: 'test', seed: 'reach', game: testGame() }).map;
  const exits = tiles.filter((tile) => tile.exit);
  const gates = tiles.filter(
    ({ hexobject }) => hexobject && getMeta(hexobject.hexobjectKey).enter !== undefined,
  );
  const targets = tiles.filter(
    ({ hexobject }) => hexobject?.isInteractable && mustBeReachable(hexobject.hexobjectKey),
  );
  return { tiles, exits, gates, targets };
}

describe('static boards (REQ-BOARD-004)', () => {
  it.each(BOARDS)(
    'REQ-BOARD-004 %s: every interactable object and every exit is reachable from each way in, trees being cut on the way',
    (key) => {
      const { tiles, exits, gates, targets } = boardOf(key);
      const starts = [...exits, ...gates];
      expect(starts.length).toBeGreaterThan(0);
      expect(targets.length).toBeGreaterThan(0);

      for (const start of starts) {
        const reached = stoodOn(tiles, start);
        for (const exit of exits) {
          expect(reached.has(coordinateKey(exit.coordinates)), `${key} exit`).toBe(true);
        }
        for (const target of targets) {
          const touched = getHexNeighbors(target.coordinates).some((hex) =>
            reached.has(coordinateKey(hex)),
          );
          const label = `${key} ${target.hexobject!.hexobjectKey} ${coordinateKey(target.coordinates)}`;
          expect(touched, label).toBe(true);
        }
      }
    },
  );

  it('REQ-BOARD-004 an object behind closed terrain counts as unreachable', () => {
    const { tiles, exits, targets } = boardOf('silesia-north');
    const rock = targets.find((tile) => tile.hexobject!.hexobjectKey === 'rock')!;
    const around = new Set(getHexNeighbors(rock.coordinates).map(coordinateKey));
    for (const tile of tiles) {
      if (around.has(coordinateKey(tile.coordinates))) tile.terrain = 'water';
    }
    const reached = stoodOn(tiles, exits[0]);
    expect([...around].some((key) => reached.has(key))).toBe(false);
  });
});
