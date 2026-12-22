import { z } from 'zod';
import type { EntryPuzzle } from '../content/delves/delve-profile-schema';
import { findShortestPath } from '../hero-movement/pathfinding-service';
import { cellIndexOf, enterableNeighbours, HERO_STEP } from '../boards/board-queries';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { transitionContractOf } from '../map/transition-contract-of';
import { matchingNexts } from '../quests/sequences/alternatives';
import { pickDecoys } from '../quests/sequences/decoys';
import { generateSequence } from '../quests/sequences/generate';
import { continueFrom, SequenceRuleSchema, termsFitLimits } from '../quests/sequences/rules';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { pickRandom } from '../utils/random';
import { deriveStream } from '../utils/random-seeded';
import { boardCellsWithTokens, concealedTokenOn, tokenOn } from '../world/token-commands';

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
    lostTrail: z.array(z.object({ hex, number: z.number().int() })).optional(),
  }),
]);

export type EntryPuzzleState = z.infer<typeof entryPuzzleStateSchema>;

export function secretPathFailed(puzzle: EntryPuzzleState | undefined): boolean {
  return (puzzle?.lostTrail?.length ?? 0) > 0;
}

export function secretPathFinished(puzzle: EntryPuzzleState): boolean {
  return secretPathSteps(puzzle) === puzzle.trail.length;
}

function secretPathSteps(puzzle: EntryPuzzleState): number {
  return puzzle.solved + (puzzle.lostTrail?.length ?? 0);
}

function secretPathFrontier(puzzle: EntryPuzzleState): IHexCoordinates {
  return puzzle.lostTrail?.at(-1)?.hex ?? puzzle.trail[puzzle.solved - 1] ?? puzzle.origin;
}

function secretPathFloor(map: HexMapModel) {
  return {
    cells: map.cells.map((tile) => ({
      coordinates: tile.coordinates,
      isRevealed: true,
      movementBlocked: tile.movementBlocked,
      hexobject: tokenOn(map, tile),
      terrain: tile.terrain,
    })),
  };
}

export function hiddenDescentOf(map: HexMapModel): IHexCoordinates | undefined {
  return map.cells.find(
    (tile) => transitionContractOf(concealedTokenOn(map, tile))?.to.source === 'LEVEL_DOWN',
  )?.coordinates;
}

export function createSecretPath(
  map: HexMapModel,
  origin: IHexCoordinates,
  descent: IHexCoordinates,
  settings: EntryPuzzle,
  seed: string,
): EntryPuzzleState | null {
  const floor = secretPathFloor(map);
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
  return floor.cells.flatMap(({ coordinates: waypoint }) => {
    const first = findShortestPath(floor, origin, waypoint);
    if (!first || first.length < 2) return [];
    const visited = new Set(first.slice(0, -1).map(coordinateKey));
    const remaining = {
      cells: floor.cells.filter(({ coordinates }) => !visited.has(coordinateKey(coordinates))),
    };
    return targets.flatMap((target) => {
      const last = findShortestPath(remaining, waypoint, target);
      if (!last || first.length + last.length - 2 < minSteps) return [];
      return [[...first.slice(1), ...last.slice(1)]];
    });
  });
}

export function advanceSecretPath(
  map: HexMapModel,
  puzzle: EntryPuzzleState,
  from: IHexCoordinates,
  target: IHexCoordinates,
): EntryPuzzleState {
  if (
    secretPathFinished(puzzle) ||
    coordinateKey(from) !== coordinateKey(secretPathFrontier(puzzle))
  )
    return puzzle;
  const targetKey = coordinateKey(target);
  if (!secretPathFailed(puzzle) && coordinateKey(puzzle.trail[puzzle.solved]) === targetKey)
    return { ...puzzle, solved: puzzle.solved + 1 };
  if (puzzle.solved < puzzle.hintSteps) return puzzle;
  const choice = map.cells.find(
    ({ coordinates }) => coordinateKey(coordinates) === targetKey,
  )?.secretPathNumber;
  if (!choice || choice.hint) return puzzle;
  return {
    ...puzzle,
    lostTrail: [...(puzzle.lostTrail ?? []), { hex: target, number: choice.value }],
  };
}

export function secretPathRetreat(
  map: HexMapModel,
  puzzle: EntryPuzzleState,
  from: IHexCoordinates,
): Set<string> {
  const route =
    findShortestPath(map, from, puzzle.origin) ??
    findShortestPath(secretPathFloor(map), from, puzzle.origin);
  return new Set((route ?? [from]).map(coordinateKey));
}

function choiceNumbers(puzzle: EntryPuzzleState, count: number, seed: string): number[] {
  const step = secretPathSteps(puzzle);
  const loss = puzzle.lostTrail ?? [];
  const seen = [...puzzle.terms.slice(0, puzzle.solved), ...loss.map(({ number }) => number)];
  const last = loss.at(-1);
  const continuation = last
    ? continueFrom(puzzle.rule, step, last.number, puzzle.trail.length)
    : [];
  const terms =
    last && termsFitLimits(continuation, MAX_DIGITS) ? continuation : puzzle.terms.slice(step);
  const [next, after] = terms;
  const decoys = pickDecoys(
    {
      rule: puzzle.rule,
      step: step + 1,
      seen,
      next,
      after: after ?? null,
      length: puzzle.trail.length,
      maxDigits: MAX_DIGITS,
    },
    count - 1,
    deriveStream(seed, `secret-path-decoys:${step}`),
  );
  const taken = new Set([next, ...matchingNexts(seen), ...decoys]);
  for (let number = 1; decoys.length < count - 1; number += 1) {
    if (!taken.has(number)) decoys.push(number);
  }
  return [next, ...decoys];
}

export function showSecretPathNumbers(map: HexMapModel, puzzle: EntryPuzzleState, seed: string) {
  for (const tile of map.cells) tile.secretPathNumber = undefined;
  if (secretPathFinished(puzzle)) return;
  const byKey = new Map(map.cells.map((tile) => [coordinateKey(tile.coordinates), tile]));
  const past = [puzzle.origin, ...puzzle.trail.slice(0, puzzle.solved)];
  for (const [index, at] of past.slice(1).entries()) {
    byKey.get(coordinateKey(at))!.secretPathNumber = { value: puzzle.terms[index], hint: true };
  }
  const path = puzzle.lostTrail ?? [];
  const last = path.at(-1);
  const pastKeys = new Set([...past, ...path.map(({ hex }) => hex)].map(coordinateKey));
  const reachable = enterableNeighbours(
    cellIndexOf(map),
    secretPathFrontier(puzzle),
    HERO_STEP,
    boardCellsWithTokens(map),
  );
  const unvisited = reachable.filter(
    ({ coordinates }) => !pastKeys.has(coordinateKey(coordinates)),
  );
  const choices = unvisited.length || !last ? unvisited : reachable;
  const anchor = last
    ? pickRandom(choices, deriveStream(seed, `lost-choice:${secretPathSteps(puzzle)}`))?.coordinates
    : puzzle.trail[puzzle.solved];
  const correctKey = anchor ? coordinateKey(anchor) : null;
  const correctShown = choices.some(({ coordinates }) => coordinateKey(coordinates) === correctKey);
  const [next, ...decoys] = choiceNumbers(puzzle, choices.length + (correctShown ? 0 : 1), seed);
  for (const { coordinates } of choices) {
    const key = coordinateKey(coordinates);
    const tile = byKey.get(key)!;
    tile.secretPathNumber =
      key === correctKey
        ? { value: next, hint: !last && puzzle.solved < puzzle.hintSteps }
        : { value: decoys.shift()!, hint: false };
  }
  if (last)
    byKey.get(coordinateKey(last.hex))!.secretPathNumber = { value: last.number, hint: false };
}
