import { ApiError } from '@/api/client';
import { PlayerSocketError } from './player-socket';

const SAVE_FORMAT_UNSUPPORTED = 'SAVE_FORMAT_UNSUPPORTED';

export function isUnsupportedSave(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.status === 409 && error.body?.code === SAVE_FORMAT_UNSUPPORTED;
  }
  return error instanceof PlayerSocketError && error.code === SAVE_FORMAT_UNSUPPORTED;
}
