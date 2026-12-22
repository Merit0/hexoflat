import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { axialToOffset, coordinateKey, getHexNeighbors, hexDistance } from '../utils/hex-utils';
import { deriveStream } from '../utils/random-seeded';
import { testBoard, testCell } from '../world/game-boards-test-setup';
import type { SeekerBoard } from './quest-state';
import { FIELD_CENTER, FIELD_RADIUS } from './treasure-field';

export const FIELD_BACKGROUND = '/hex-assets/board-hexes/stone-hex.png';
const EDGE_GAP_CHANCE = 0.35;

export interface TreasureField extends SeekerBoard {
  start: IHexCoordinates;
  exit: IHexCoordinates;
  map: HexMapModel;
}

function disc(radius: number): IHexCoordinates[] {
  const cells: IHexCoordinates[] = [];
  for (let dq = -radius; dq <= radius; dq += 1)
    for (let dr = Math.max(-radius, -dq - radius); dr <= Math.min(radius, -dq + radius); dr += 1)
      cells.push(axialToOffset({ q: FIELD_CENTER.q + dq, r: FIELD_CENTER.r + dr }));
  return cells;
}

export function createTreasureField(seed: string): TreasureField {
  const random = deriveStream(seed, 'quest:field');
  const ringOf = (at: IHexCoordinates) => hexDistance(axialToOffset(FIELD_CENTER), at);
  const floor = disc(FIELD_RADIUS).filter(
    (at) => ringOf(at) < FIELD_RADIUS || random() >= EDGE_GAP_CHANCE,
  );
  const edge = floor
    .filter((at) => ringOf(at) === FIELD_RADIUS)
    .sort((a, b) => coordinateKey(a).localeCompare(coordinateKey(b)));
  const start = edge[Math.floor(random() * edge.length)];
  const border = disc(FIELD_RADIUS + 1).filter((at) => ringOf(at) > FIELD_RADIUS);
  const borderKeys = new Set(border.map(coordinateKey));
  const exit = getHexNeighbors(start).find((at) => borderKeys.has(coordinateKey(at)))!;
  const map = testBoard({
    id: 'treasure-field',
    width: 26,
    height: 20,
    cells: [...floor, ...border].map(testCell),
  });
  return { floor, start, exit, map, tokenMap: map };
}
