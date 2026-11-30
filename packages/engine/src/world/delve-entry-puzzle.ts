import type { DomainEvent } from '../commands/types';
import { delveProfileOf } from '../content/delves';
import type { DelveRecord } from '../delves/delve-record';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { createSecretPath, secretPathFrontier, showSecretPathNumbers } from '../delves/secret-path';
import { applyEffectsCommand } from '../effects/apply-effects';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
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
  if (!puzzle || puzzle.solved === puzzle.trail.length) return [];
  if (
    coordinateKey(from) !== coordinateKey(secretPathFrontier(puzzle)) ||
    coordinateKey(target) !== coordinateKey(puzzle.trail[puzzle.solved])
  )
    return [];
  world.entryPuzzle = { ...puzzle, solved: puzzle.solved + 1 };
  showSecretPathNumbers(world.map, world.entryPuzzle, world.worldSeed);
  if (world.entryPuzzle.solved < puzzle.trail.length) return [];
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
