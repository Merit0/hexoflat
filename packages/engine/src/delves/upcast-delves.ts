import { delveLevelSchema } from './delve-record';

type StoredRecord = { levels: Record<string, unknown>[] };

function knownLevelFields(level: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(level).filter(([key]) => key in delveLevelSchema.shape));
}

export function upcastDelves(progress: Record<string, unknown>): Record<string, unknown> {
  const delves = progress.delves as { records: Record<string, StoredRecord> } | undefined;
  if (!delves) return progress;
  const records = Object.fromEntries(
    Object.entries(delves.records).map(([id, record]) => [
      id,
      { ...record, levels: record.levels.map(knownLevelFields) },
    ]),
  );
  return { ...progress, delves: { ...delves, records } };
}
