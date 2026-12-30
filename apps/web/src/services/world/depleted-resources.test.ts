import { describe, expect, it } from 'vitest';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { projectWorldSnapshot } from '@hexoflat/engine/world/client-projection';
import { exploreBoard, exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import { productionGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import type { ServerWorld } from '@hexoflat/engine/world/server-world';
import { withTokensLaidOut } from '@hexoflat/engine/world/token-layout';
import { TokenRegistry } from '@hexoflat/engine/world/token-registry';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import { parseBoardSnapshot } from './board-snapshot';
import { depletedResourcesOf } from './depleted-resources';

const MOUNTAIN = '17:12';
const STONE = '16:4';
const TREE = '5:5';

function boardOf(location: LocationKey): ServerWorld {
  const world = createServerWorld(location, location, 'seed', 'hero-1', NO_GEAR, productionGame());
  return withTokensLaidOut(world, 'DRAWN');
}

function harvest({ map }: ServerWorld, cell: string, left = 0): void {
  const tokens = TokenRegistry.required(map).stackAt(map, parseCoordinateKey(cell));
  expect(tokens.length).toBeGreaterThan(left);
  for (const { id } of tokens.slice(left).reverse()) croupierOf(map).removeToken(map, id);
}

const served = (world: ServerWorld) =>
  parseBoardSnapshot(projectWorldSnapshot(world, 'PLAYER', []));
const depletedOn = (world: ServerWorld) => [...depletedResourcesOf(served(world))];

describe('the depleted resources of a board', () => {
  it('REQ-RT-110 only the harvested mountain is depleted, a harvested stone or tree is not', () => {
    const world = boardOf('silesia');
    exploreBoard(world.map);
    expect(depletedOn(world)).toEqual([]);

    for (const cell of [MOUNTAIN, STONE, TREE]) harvest(world, cell);

    expect(depletedOn(world)).toEqual([[MOUNTAIN, 'boulder']]);
  });

  it('REQ-RT-110 a mountain with one boulder left is not depleted', () => {
    const world = boardOf('silesia');
    exploreBoard(world.map);
    harvest(world, MOUNTAIN, 1);

    expect(depletedOn(world)).toEqual([]);
  });

  it.each(['silesia-north', 'silesia-west', 'aurora'] as const)(
    'REQ-RT-111 a mountain of %s without a drawn resource stays an ordinary mountain',
    (location) => {
      const world = boardOf(location);
      exploreBoard(world.map);
      const mountains = served(world).cells.filter(
        (cell) => cell.kind === 'revealed' && cell.cellType === 'mountain',
      );

      expect(mountains.length).toBeGreaterThan(0);
      expect(depletedOn(world)).toEqual([]);
    },
  );

  it('REQ-RT-112 a depleted mountain under fog stays unknown until its cell is explored', () => {
    const world = boardOf('silesia');
    harvest(world, MOUNTAIN);
    expect(depletedOn(world)).toEqual([]);

    exploreCells(world.map, parseCoordinateKey(MOUNTAIN));

    expect(depletedOn(world)).toEqual([[MOUNTAIN, 'boulder']]);
  });
});
