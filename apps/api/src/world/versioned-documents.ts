import { z } from 'zod';
import {
  parseSaveDocument,
  SaveDocumentInvalidError,
  SaveFormatUnsupportedError,
} from '@hexoflat/engine/world/save-document-error';
import { documentFormatOf } from '@hexoflat/engine/world/world-document-format';
import { readServerDocument, writeServerDocument } from '../expedition/expedition-store';
import type { Tx } from '../player/aggregate-store';

export const mapIdSchema = z.string().regex(/^[0-9a-f-]{36}$/);

export interface VersionedDocument<T extends { format: string }> {
  readonly key: string;
  readonly format: T['format'];
  readonly schema: z.ZodType<T>;
}

export async function readVersionedDocument<T extends { format: string }>(
  tx: Tx,
  expeditionId: string,
  { key, format, schema }: VersionedDocument<T>,
): Promise<T | null> {
  const raw = await readServerDocument(tx, expeditionId, key);
  if (raw === null) return null;
  const value = parseSaveDocument(raw, format);
  const saved = documentFormatOf(value);
  if (saved !== format) throw new SaveFormatUnsupportedError(saved);
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new SaveDocumentInvalidError(format, parsed.error);
  return parsed.data;
}

export function writeVersionedDocument<T extends { format: string }>(
  tx: Tx,
  expeditionId: string,
  { key, schema }: VersionedDocument<T>,
  document: T,
): Promise<void> {
  return writeServerDocument(tx, expeditionId, key, JSON.stringify(schema.parse(document)));
}
