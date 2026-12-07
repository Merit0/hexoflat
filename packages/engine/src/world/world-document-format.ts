export const BOARD_WORLD_FORMAT = 'board-field' as const;

export function documentFormatOf(raw: unknown): unknown {
  return typeof raw === 'object' && raw !== null ? (raw as { format?: unknown }).format : undefined;
}
