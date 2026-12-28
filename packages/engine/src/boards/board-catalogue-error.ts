export type BoardCatalogueErrorCode =
  | 'UNKNOWN_BOARD'
  | 'BOARD_ID_MISMATCH'
  | 'BOARD_ROLE_NOT_UNIQUE'
  | 'MAIN_BOARD_INVALID'
  | 'ATLAS_EXIT_MISSING'
  | 'ATLAS_EXIT_UNRESOLVED'
  | 'ATLAS_EXIT_AMBIGUOUS'
  | 'DRAWING_INVALID'
  | 'TOKEN_UNKNOWN_KEY'
  | 'EXIT_WALLED_IN'
  | 'LEGEND_LETTER_CONFLICT'
  | 'TRANSITION_UNKNOWN_TARGET'
  | 'TRANSITION_CONTRACT_MISSING'
  | 'TRANSITION_WITHOUT_ENTER'
  | 'TRANSITION_FOREIGN_DIMENSION'
  | 'TRANSITION_WRONG_BOARD'
  | 'TRANSITION_AMBIGUOUS_GATE'
  | 'TRANSITION_NO_GATE_BACK'
  | 'TRANSITION_NO_ARRIVAL';

export class BoardCatalogueError extends Error {
  override readonly name = 'BoardCatalogueError';

  constructor(
    readonly code: BoardCatalogueErrorCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
  }
}
