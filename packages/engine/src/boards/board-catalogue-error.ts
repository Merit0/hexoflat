export type BoardCatalogueErrorCode =
  | 'UNKNOWN_BOARD'
  | 'BOARD_ID_MISMATCH'
  | 'BOARD_ROLE_NOT_UNIQUE'
  | 'MAIN_BOARD_INVALID'
  | 'ATLAS_EXIT_MISSING'
  | 'ATLAS_EXIT_UNRESOLVED'
  | 'ATLAS_EXIT_AMBIGUOUS'
  | 'DRAWING_INVALID'
  | 'GATE_WALLED_IN'
  | 'EXIT_WALLED_IN'
  | 'LEGEND_LETTER_CONFLICT';

export class BoardCatalogueError extends Error {
  override readonly name = 'BoardCatalogueError';

  constructor(
    readonly code: BoardCatalogueErrorCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
  }
}
