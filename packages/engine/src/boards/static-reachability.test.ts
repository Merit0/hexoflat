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
import { tokenIdOn, tokenOn } from '../world/token-commands';
import type HexMapModel from '../map/models/hex-map-model';

const BOARDS = [
  'camping',
  'silesia',
  'silesia-north',
  'silesia-west',
  'silesia-east',
  'silesia-south',
] as const;

function canBeCutAway(map: HexMapModel, tile: HexTileModel): boolean {
  const key = tokenOn(map, tile)?.hexobjectKey;
  return !!key && !!getMeta(key).actions?.[EHexActionType.CUT];
}

function staysClosed(map: HexMapModel, tile: HexTileModel): boolean {
  if (!isTerrainPassable(tile.terrain)) return true;
  const key = tokenOn(map, tile)?.hexobjectKey;
  return !!key && walledForBoardWalk(key) && !canBeCutAway(map, tile);
}

function stoodOn(
  map: HexMapModel,
  tiles: readonly HexTileModel[],
  start: HexTileModel,
): Set<string> {
  const byKey = new Map(tiles.map((tile) => [coordinateKey(tile.coordinates), tile]));
  const reached = new Set<string>();
  const queue =
    tokenIdOn(map, start) !== null ? getHexNeighbors(start.coordinates) : [start.coordinates];
  while (queue.length) {
    const here = queue.pop()!;
    const key = coordinateKey(here);
    const tile = byKey.get(key);
    if (!tile || reached.has(key) || staysClosed(map, tile)) continue;
    reached.add(key);
    queue.push(...getHexNeighbors(here));
  }
  return reached;
}

function boardOf(key: (typeof BOARDS)[number]) {
  const definition = MapRegistry.get(key);
  const { map } = definition.create({ boardId: 'test', seed: 'reach', game: testGame() });
  const { cells: tiles } = map;
  const exits = tiles.filter((tile) => tile.exit);
  const gates = tiles.filter((tile) => {
    const hexobject = tokenOn(map, tile);
    return hexobject && getMeta(hexobject.hexobjectKey).enter !== undefined;
  });
  const targets = tiles.filter((tile) => {
    const hexobject = tokenOn(map, tile);
    return hexobject?.isInteractable && mustBeReachable(hexobject.hexobjectKey);
  });
  return { map, tiles, exits, gates, targets };
}

describe('static boards (REQ-BOARD-004)', () => {
  it.skip.each(BOARDS)(
    'REQ-BOARD-004 %s: every interactable object and every exit is reachable from each way in, trees being cut on the way',
    (key) => {
      const { map, tiles, exits, gates, targets } = boardOf(key);
      const starts = [...exits, ...gates];
      expect(starts.length).toBeGreaterThan(0);
      expect(targets.length).toBeGreaterThan(0);

      for (const start of starts) {
        const reached = stoodOn(map, tiles, start);
        for (const exit of exits) {
          expect(reached.has(coordinateKey(exit.coordinates)), `${key} exit`).toBe(true);
        }
        for (const target of targets) {
          const touched = getHexNeighbors(target.coordinates).some((hex) =>
            reached.has(coordinateKey(hex)),
          );
          const label = `${key} ${tokenOn(map, target)!.hexobjectKey} ${coordinateKey(target.coordinates)}`;
          expect(touched, label).toBe(true);
        }
      }
    },
  );

  it.skip('REQ-BOARD-004 an object behind closed terrain counts as unreachable', () => {
    const { map, tiles, exits, targets } = boardOf('silesia-north');
    const rock = targets.find((tile) => tokenOn(map, tile)!.hexobjectKey === 'rock')!;
    const around = new Set(getHexNeighbors(rock.coordinates).map(coordinateKey));
    for (const tile of tiles) {
      if (around.has(coordinateKey(tile.coordinates))) Object.assign(tile, { terrain: 'water' });
    }
    const reached = stoodOn(map, tiles, exits[0]);
    expect([...around].some((key) => reached.has(key))).toBe(false);
  });
});
