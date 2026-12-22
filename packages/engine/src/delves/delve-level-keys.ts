import { DELVE_PROFILES, type DelveProfile } from '../content/delves';
import type { EntryPuzzle } from '../content/delves/delve-profile-schema';
import {
  DELVE_LEVEL_KINDS,
  delveLevelBoard,
  delveLevelRecipeId,
  type DelveLevelBoard,
  type DelveLevelKind,
} from './delve-levels';
import type { DelveRecord } from './delve-record';

type KeyedRecord = Pick<DelveRecord, 'generation'>;

export function delveLevelBoardOf(record: KeyedRecord, kind: DelveLevelKind): DelveLevelBoard {
  return record.generation.boards[kind];
}

export function delveEntryPuzzle(record: KeyedRecord): EntryPuzzle {
  return record.generation.entryPuzzle;
}

export function delveLevelParamsOf(
  recipeId: string,
  profiles: readonly DelveProfile[] = DELVE_PROFILES,
): Record<string, unknown> {
  for (const profile of profiles)
    for (const kind of DELVE_LEVEL_KINDS)
      if (delveLevelRecipeId(profile, kind) === recipeId)
        return delveLevelBoard(profile, kind).params;
  return {};
}
