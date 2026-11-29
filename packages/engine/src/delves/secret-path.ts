import { z } from 'zod';
import type { EntryPuzzle } from '../content/delves/delve-profile-schema';
import { findShortestPath } from '../hero-movement/pathfinding-service';
import { buildTileIndex, getTraversableNeighbors } from '../hero-movement/movement-grid';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { matchingNexts } from '../quests/sequences/alternatives';
import { pickDecoys } from '../quests/sequences/decoys';
import { generateSequence } from '../quests/sequences/generate';
import { SequenceRuleSchema } from '../quests/sequences/rules';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { deriveStream } from '../utils/random-seeded';

const hex = z.object({ columnIndex: z.number().int(), rowIndex: z.number().int() });
const MAX_DIGITS = 4;

export const entryPuzzleStateSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('secret-path'),
    origin: hex,
    descent: hex,
    trail: z.array(hex).min(1),
    terms: z.array(z.number().int()),
    rule: SequenceRuleSchema,
    hintSteps: z.number().int().positive(),
    solved: z.number().int().nonnegative(),
  }),
]);

export type EntryPuzzleState = z.infer<typeof entryPuzzleStateSchema>;

export function secretPathFrontier(puzzle: EntryPuzzleState): IHexCoordinates {
  return puzzle.trail[puzzle.solved - 1] ?? puzzle.origin;
}

export function createSecretPath(
  map: HexMapModel,
  origin: IHexCoordinates,
  settings: EntryPuzzle,
  seed: string,
): EntryPuzzleState | null {
  const descent = map.tiles.find(
    ({ hiddenObject }) => hiddenObject?.hexobjectKey === HEXOBJECT_KEYS.DELVE_DESCENT,
  )?.coordinates;
  if (!descent) return null;
  const floor = {
    tiles: map.tiles.map((tile) => ({
      coordinates: tile.coordinates,
      isRevealed: true,
      movementBlocked: tile.movementBlocked,
      hexobject: tile.hexobject,
      terrain: tile.terrain,
    })),
  };
  const targets = getHexNeighbors(descent);
  const minSteps = Math.max(6, settings.hintSteps + 2);
  const direct = targets.flatMap((target) => {
    const path = findShortestPath(floor, origin, target);
    return path && path.length >= minSteps + 1 ? [path.slice(1)] : [];
  });
  const trails = (direct.length ? direct : detourTrails(floor, origin, targets, minSteps)).sort(
    (a, b) => a.length - b.length,
  );
  if (!trails.length) return null;
  const shortest = trails.filter(({ length }) => length === trails[0].length);
  const random = deriveStream(seed, 'secret-path');
  const trail = shortest[Math.floor(random() * shortest.length)];
  const sequence = generateSequence(
    { ...settings, steps: trail.length, maxDigits: MAX_DIGITS },
    random,
  );
  return { kind: 'secret-path', origin, descent, trail, ...sequence, solved: 0 };
}

function detourTrails(
  floor: Parameters<typeof findShortestPath>[0],
  origin: IHexCoordinates,
  targets: IHexCoordinates[],
  minSteps: number,
): IHexCoordinates[][] {
  return floor.tiles.flatMap(({ coordinates: waypoint }) => {
    const first = findShortestPath(floor, origin, waypoint);
    if (!first || first.length < 2) return [];
    const visited = new Set(first.slice(0, -1).map(coordinateKey));
    const remaining = {
      tiles: floor.tiles.filter(({ coordinates }) => !visited.has(coordinateKey(coordinates))),
    };
    return targets.flatMap((target) => {
      const last = findShortestPath(remaining, waypoint, target);
      if (!last || first.length + last.length - 2 < minSteps) return [];
      return [[...first.slice(1), ...last.slice(1)]];
    });
  });
}

export function showSecretPathNumbers(map: HexMapModel, puzzle: EntryPuzzleState, seed: string) {
  for (const tile of map.tiles) tile.secretPathNumber = undefined;
  if (puzzle.solved === puzzle.trail.length) return;
  const index = buildTileIndex(map);
  const used = new Set(puzzle.trail.slice(0, puzzle.solved).map(coordinateKey));
  used.add(coordinateKey(puzzle.origin));
  const correctKey = coordinateKey(puzzle.trail[puzzle.solved]);
  const seen = puzzle.terms.slice(0, puzzle.solved);
  const next = puzzle.terms[puzzle.solved];
  const candidates = getTraversableNeighbors(index, secretPathFrontier(puzzle)).filter(
    ({ coordinates }) => !used.has(coordinateKey(coordinates)),
  );
  const decoyCount = candidates.length - 1;
  const decoys = pickDecoys(
    {
      rule: puzzle.rule,
      step: puzzle.solved + 1,
      seen,
      next,
      after: puzzle.terms[puzzle.solved + 1] ?? null,
      length: puzzle.trail.length,
      maxDigits: MAX_DIGITS,
    },
    decoyCount,
    deriveStream(seed, `secret-path-decoys:${puzzle.solved}`),
  );
  const taken = new Set([next, ...matchingNexts(seen), ...decoys]);
  for (let number = 1; decoys.length < decoyCount; number += 1) {
    if (!taken.has(number)) decoys.push(number);
  }
  for (const tile of map.tiles) {
    const key = coordinateKey(tile.coordinates);
    const previous = puzzle.trail.findIndex((at) => coordinateKey(at) === key);
    if (previous >= 0 && previous < puzzle.solved) {
      tile.secretPathNumber = { value: puzzle.terms[previous], hint: true };
    } else if (key === correctKey) {
      tile.secretPathNumber = { value: next, hint: puzzle.solved < puzzle.hintSteps };
    } else if (candidates.includes(tile)) {
      tile.secretPathNumber = { value: decoys.shift()!, hint: false };
    }
  }
}
