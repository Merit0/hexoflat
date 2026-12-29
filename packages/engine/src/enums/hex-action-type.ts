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

export const HAND_ACTIONS = [
  EHexActionType.ENTER,
  EHexActionType.TAKE,
  EHexActionType.OPEN,
] as const;
export type HandAction = (typeof HAND_ACTIONS)[number];
export const TOOL_ACTIONS = [EHexActionType.CUT, EHexActionType.MINE] as const;
export type ToolAction = (typeof TOOL_ACTIONS)[number];
export const TOKEN_ACTIONS = [...HAND_ACTIONS, ...TOOL_ACTIONS] as const;
export type TokenAction = (typeof TOKEN_ACTIONS)[number];
