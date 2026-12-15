import type { THexobjectKey } from '../registry/hexobjects-registry';
import { CONTENT } from './content-map';

export const TOKEN_UNKNOWN_KEY = 'TOKEN_UNKNOWN_KEY' as const;

export function isContentKey(raw: unknown): raw is THexobjectKey {
  return typeof raw === 'string' && Object.hasOwn(CONTENT, raw);
}

export function contentKey(raw: string): THexobjectKey {
  if (!isContentKey(raw))
    throw new Error(`${TOKEN_UNKNOWN_KEY}: no token type "${raw}" in content`);
  return raw;
}
