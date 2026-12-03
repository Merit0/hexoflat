import { gatesDescent } from '../boards/pipeline/pieces/descent';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import { delveProfileOf } from '../content/delves';
import type { EntryPuzzle } from '../content/delves/delve-profile-schema';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { delveLevelBoard, type DelveLevelBoard, type DelveLevelKind } from './delve-levels';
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
