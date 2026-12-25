import { EHexActionType } from '../enums/hex-action-type';

export const TOKEN_ACTIONS = [EHexActionType.ENTER] as const;
export type TokenAction = (typeof TOKEN_ACTIONS)[number];

const CAPABILITY_FOR = {
  [EHexActionType.ENTER]: 'canEnter',
} as const satisfies Record<TokenAction, string>;
type Capability = (typeof CAPABILITY_FOR)[TokenAction];

export interface ToolType {
  readonly capabilities: Readonly<Partial<Record<Capability, boolean>>>;
}

export interface TargetType {
  readonly actions?: Readonly<Partial<Record<TokenAction, unknown>>>;
}

export function analyseInteraction(
  { capabilities }: ToolType,
  { actions }: TargetType,
): readonly TokenAction[] {
  return TOKEN_ACTIONS.filter(
    (action) => capabilities[CAPABILITY_FOR[action]] === true && actions?.[action] !== undefined,
  );
}
