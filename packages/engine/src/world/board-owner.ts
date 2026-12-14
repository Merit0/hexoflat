import { z } from 'zod';
import type { BoardDescriptor } from '../boards/board-descriptors';
import { isDelveLocation } from '../registry/location-key';
import { assertNever } from '../utils/assert-never';

export const BOARD_OWNERS = ['WORLD', 'VISIT', 'BATTLE'] as const;
export const boardOwnerSchema = z.enum(BOARD_OWNERS);
export type BoardOwner = z.infer<typeof boardOwnerSchema>;

export function isSeekerBoardId(mapId: string): boolean {
  return mapId.startsWith('seeker:');
}

export function boardOwnerOf(
  descriptor: BoardDescriptor | null | undefined,
  locationKey: string,
): BoardOwner {
  if (!descriptor) return isDelveLocation(locationKey) ? 'VISIT' : 'WORLD';
  switch (descriptor.kind) {
    case 'STATIC':
      return 'WORLD';
    case 'RECIPE':
      return 'VISIT';
    default:
      return assertNever(descriptor);
  }
}
