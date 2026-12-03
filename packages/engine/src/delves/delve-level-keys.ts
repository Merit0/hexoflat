import { gatesDescent } from '../boards/pipeline/pieces/descent';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import { DELVE_PROFILES, delveProfileOf, type DelveProfile } from '../content/delves';
import type { EntryPuzzle } from '../content/delves/delve-profile-schema';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import {
  DELVE_LEVEL_KINDS,
  delveLevelBoard,
  delveLevelRecipeId,
  type DelveLevelBoard,
  type DelveLevelKind,
} from './delve-levels';
import type { DelveRecord } from './delve-record';

type KeyedRecord = Pick<DelveRecord, 'profileId' | 'generation'>;

export function descentKeyOf(recipe: Pick<BoardRecipeInput, 'id' | 'stages'>): THexobjectKey {
  const gate = recipe.stages.gates?.find((piece) => piece.kind === gatesDescent.id);
  if (!gate) throw new Error(`recipe "${recipe.id}" has no descent gate`);
  return gatesDescent.schema.parse(gate).hexobject;
}

export function delveLevelBoardOf(record: KeyedRecord, kind: DelveLevelKind): DelveLevelBoard {
  const { generation } = record;
  const pinned = kind !== 'entry' || generation?.entryPuzzle ? generation?.boards[kind] : undefined;
  return pinned ?? delveLevelBoard(delveProfileOf(record.profileId), kind);
}

export function delveDescentKey(record: KeyedRecord, kind: DelveLevelKind): THexobjectKey {
  return descentKeyOf(delveLevelBoardOf(record, kind).recipe);
}

export function delveEntryPuzzle(record: KeyedRecord): EntryPuzzle {
  return record.generation?.entryPuzzle ?? delveProfileOf(record.profileId).entryPuzzle;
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
