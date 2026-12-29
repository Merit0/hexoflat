export enum EHexActionType {
  CUT = 'CUT',
  MINE = 'MINE',
  TAKE = 'TAKE',
  USE = 'USE',
  OPEN = 'OPEN',
  ENTER = 'ENTER',
  ATTACK = 'ATTACK',
  SCOUT = 'SCOUT',
}

export const TOKEN_ACTIONS = [EHexActionType.ENTER, EHexActionType.TAKE] as const;
export type TokenAction = (typeof TOKEN_ACTIONS)[number];
