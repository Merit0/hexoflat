export const BOARD_WORLD_FORMAT = 'board-cells-v4' as const;

export function documentFormatOf(raw: unknown): unknown {
  return typeof raw === 'object' && raw !== null ? (raw as { format?: unknown }).format : undefined;
}
