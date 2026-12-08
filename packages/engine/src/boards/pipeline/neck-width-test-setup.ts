import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import type { IHexCoordinates } from '../../map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors } from '../../utils/hex-utils';
import { parseCoordinateKey } from '../board-cell-map';
import { isTerrainPassable } from '../terrain';
import type { PipelineBoard } from './run-board-pipeline';
import { tokenOn } from '../../world/token-commands';

const NOT_FLOOR: ReadonlySet<string> = new Set([
  HEXOBJECT_KEYS.STONE_WALL,
  HEXOBJECT_KEYS.CAVE_EXIT,
  HEXOBJECT_KEYS.DELVE_DESCENT,
  HEXOBJECT_KEYS.DELVE_EXIT_PORTAL,
]);

export function floorKeys(built: PipelineBoard): Set<string> {
  return new Set(
    built.map.tiles
      .filter((tile) => isTerrainPassable(tile.terrain))
      .filter((tile) => {
        const object = tokenOn(built.map, tile);
        return !object || !NOT_FLOOR.has(object.hexobjectKey);
      })
      .map((tile) => coordinateKey(tile.coordinates)),
  );
}

export function regionFloorSizes(built: PipelineBoard): number[] {
  const floor = floorKeys(built);
  return built.regions.map(
    (region) => region.cells.filter((cell) => floor.has(coordinateKey(cell))).length,
  );
}

const neighbourKeys = (key: string) => getHexNeighbors(parseCoordinateKey(key)).map(coordinateKey);

class FlowGraph {
  private readonly residual = new Map<string, Map<string, number>>();

  link(from: string, to: string): void {
    this.edgesOf(from).set(to, 1);
    if (!this.edgesOf(to).has(from)) this.edgesOf(to).set(from, 0);
  }

  maxFlow(source: string, sink: string): number {
    let flow = 0;
    while (this.augment(source, sink)) flow += 1;
    return flow;
  }

  private edgesOf(node: string): Map<string, number> {
    const known = this.residual.get(node);
    if (known) return known;
    const created = new Map<string, number>();
    this.residual.set(node, created);
    return created;
  }

  private augment(source: string, sink: string): boolean {
    const cameFrom = new Map<string, string>([[source, source]]);
    const queue = [source];
    while (queue.length && !cameFrom.has(sink)) {
      const node = queue.shift()!;
      for (const [next, capacity] of this.edgesOf(node)) {
        if (capacity === 0 || cameFrom.has(next)) continue;
        cameFrom.set(next, node);
        queue.push(next);
      }
    }
    if (!cameFrom.has(sink)) return false;
    for (let node = sink; node !== source;) {
      const previous = cameFrom.get(node)!;
      this.edgesOf(previous).set(node, this.edgesOf(previous).get(node)! - 1);
      this.edgesOf(node).set(previous, this.edgesOf(node).get(previous)! + 1);
      node = previous;
    }
    return true;
  }
}

function widthBetween(a: Set<string>, b: Set<string>, necks: Set<string>): number {
  const graph = new FlowGraph();
  for (const key of necks) {
    graph.link(`in ${key}`, `out ${key}`);
    for (const near of neighbourKeys(key)) {
      if (a.has(near)) graph.link('source', `in ${key}`);
      if (b.has(near)) graph.link(`out ${key}`, 'sink');
      if (necks.has(near)) graph.link(`out ${key}`, `in ${near}`);
    }
  }
  return graph.maxFlow('source', 'sink');
}

export function neckWidths(built: PipelineBoard): { link: string; width: number }[] {
  const keysOf = (cells: IHexCoordinates[]) => new Set(cells.map(coordinateKey));
  const regions = new Map(built.regions.map((region) => [region.id, keysOf(region.cells)]));
  const necks = floorKeys(built);
  for (const cells of regions.values()) cells.forEach((key) => necks.delete(key));
  return built.links.map(({ from, to }) => ({
    link: `${from}-${to}`,
    width: widthBetween(regions.get(from)!, regions.get(to)!, necks),
  }));
}
