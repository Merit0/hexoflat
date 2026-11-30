import type { DomainEvent } from '../commands/types';
import { delveProfileOf } from '../content/delves';
import type { DelveRecord } from '../delves/delve-record';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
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
import type { ServerWorld } from './server-world';

export function ensureDelveEntryPuzzle(world: ServerWorld, record: DelveRecord): boolean {
  if (world.entryPuzzle || !world.heroCoordinates) return false;
  if (!record.levels.some(({ kind, mapId }) => kind === 'entry' && mapId === world.mapId))
    return false;
  if (
    !world.map.tiles.some(
      ({ hiddenObject }) => hiddenObject?.hexobjectKey === HEXOBJECT_KEYS.DELVE_DESCENT,
    )
  )
    return false;
  const settings = record.generation?.entryPuzzle ?? delveProfileOf(record.profileId).entryPuzzle;
  const puzzle = createSecretPath(world.map, world.heroCoordinates, settings, world.worldSeed);
  if (!puzzle) throw new Error('No secret path on the entry level');
  world.entryPuzzle = puzzle;
  showSecretPathNumbers(world.map, puzzle, world.worldSeed);
  return true;
}

export function stepDelveEntryPuzzle(
  world: ServerWorld,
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
  if (secretPathFailed(updated)) return revealFailureEnemy(world, updated, target);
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
  puzzle: EntryPuzzleState,
  from: IHexCoordinates,
): DomainEvent[] {
  const retreat = secretPathRetreat(world.map, puzzle, from);
  const candidates = world.map.tiles
    .filter(({ coordinates, hexobject }) => !hexobject && !retreat.has(coordinateKey(coordinates)))
    .sort((a, b) => hexDistance(from, a.coordinates) - hexDistance(from, b.coordinates));
  for (const tile of candidates) {
    const placed = placeMapObject(world.map, HEXOBJECT_KEYS.LONE_SKELETON, {
      strategy: 'empty',
      coordinates: tile.coordinates,
    });
    if (!placed.ok) continue;
    tile.isRevealed = true;
    return [{ type: 'DELVE_ENTRY_PUZZLE_LOST', payload: { target: tile.coordinates } }];
  }
  throw new Error('No place for the secret path enemy');
}
