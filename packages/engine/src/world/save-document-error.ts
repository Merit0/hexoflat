export class SaveFormatUnsupportedError extends Error {
  readonly code = 'SAVE_FORMAT_UNSUPPORTED';

  constructor(readonly found: unknown) {
    super('Unsupported save format');
    this.name = 'SaveFormatUnsupportedError';
  }
}

export class SaveDocumentInvalidError extends Error {
  readonly code = 'SAVE_DOCUMENT_INVALID';

  constructor(
    readonly document: string,
    cause?: unknown,
  ) {
    super(`Invalid save document: ${document}`, { cause });
    this.name = 'SaveDocumentInvalidError';
  }
}

export function parseSaveDocument(text: string, document: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new SaveDocumentInvalidError(document, error);
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new SaveDocumentInvalidError(document);
  return value as Record<string, unknown>;
}
