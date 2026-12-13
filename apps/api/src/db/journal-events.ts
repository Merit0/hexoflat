import { SaveDocumentInvalidError } from '@hexoflat/engine/world/save-document-error';
import { z } from 'zod';

const journalEventsSchema = z.array(z.strictObject({ type: z.string().min(1), payload: z.json() }));

export function readJournalEvents(raw: unknown) {
  const parsed = journalEventsSchema.safeParse(raw);
  if (!parsed.success) throw new SaveDocumentInvalidError('command_journal.events', parsed.error);
  return parsed.data;
}
