import type { DomainEvent } from '../commands/types';
import { delveDescentKey, delveEntryPuzzle } from '../delves/delve-level-keys';
import type { DelveRecord } from '../delves/delve-record';
import {
  advanceSecretPath,
  createSecretPath,
  secretPathFailed,
  secretPathFinished,
  secretPathRetreat,
  showSecretPathNumbers,
  type EntryPuzzleState,
} from '../delves/secret-path';
import { applyEffectsCommand } from '../effects/apply-effects';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { placeMapObject } from '../map/object-placement';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import type { ServerWorld } from './server-world';
import { tokenIdOn, tokenOn } from './token-commands';
import { returnHexOf } from './hero-presence';

export function ensureDelveEntryPuzzle(world: ServerWorld, record: DelveRecord): boolean {
  const at = returnHexOf(world);
  if (world.entryPuzzle || !at) return false;
  if (!record.levels.some(({ kind, mapId }) => kind === 'entry' && mapId === world.mapId))
    return false;
  const descent = delveDescentKey(record, 'entry');
  if (
    !world.map.tiles.some((tile) => tokenOn(world.map, tile, 'COVERED')?.hexobjectKey === descent)
  )
    return false;
  const settings = delveEntryPuzzle(record);
  const puzzle = createSecretPath(world.map, at, settings, world.worldSeed, descent);
  if (!puzzle) throw new Error('No secret path on the entry level');
  world.entryPuzzle = puzzle;
  showSecretPathNumbers(world.map, puzzle, world.worldSeed);
  return true;
}

export function stepDelveEntryPuzzle(
  world: ServerWorld,
  record: DelveRecord | undefined,
  from: IHexCoordinates,
  target: IHexCoordinates,
): DomainEvent[] {
  const puzzle = world.entryPuzzle;
  if (!puzzle) return [];
  const updated = advanceSecretPath(world.map, puzzle, from, target);
  if (updated === puzzle) return [];
  world.entryPuzzle = updated;
  showSecretPathNumbers(world.map, updated, world.worldSeed);
  if (!secretPathFinished(updated)) return [];
  if (secretPathFailed(updated)) {
    if (!record) throw new Error('A failed secret path needs its delve record');
    return revealFailureEnemy(world, delveEntryPuzzle(record).failureEnemy, updated, target);
  }
  return applyEffectsCommand(
    { map: world.map, heroes: {} },
    {
      type: 'APPLY_EFFECTS',
      payload: {
        effects: [
          { effectId: 'reveal-object', target: puzzle.descent },
          { effectId: 'clear-fog', target: puzzle.descent },
        ],
      },
    },
  ).events;
}

function revealFailureEnemy(
  world: ServerWorld,
  enemy: THexobjectKey,
  puzzle: EntryPuzzleState,
  from: IHexCoordinates,
): DomainEvent[] {
  const retreat = secretPathRetreat(world.map, puzzle, from);
  const candidates = world.map.tiles
    .filter(
      (tile) =>
        tokenIdOn(world.map, tile) === null && !retreat.has(coordinateKey(tile.coordinates)),
    )
    .sort((a, b) => hexDistance(from, a.coordinates) - hexDistance(from, b.coordinates));
  for (const tile of candidates) {
    const placed = placeMapObject(world.map, enemy, {
      strategy: 'empty',
      coordinates: tile.coordinates,
    });
    if (placed.ok) {
      tile.isRevealed = true;
      return [{ type: 'DELVE_ENTRY_PUZZLE_LOST', payload: { target: tile.coordinates } }];
    }
    if (placed.reason === 'TOKEN_REFUSED')
      return [{ type: 'DELVE_ENTRY_PUZZLE_LOST', payload: {} }];
  }
  throw new Error('No place for the secret path enemy');
}
