import { EHexActionType } from '../enums/hex-action-type';

export const TOKEN_ACTIONS = [EHexActionType.ENTER] as const;
export type TokenAction = (typeof TOKEN_ACTIONS)[number];

const CAPABILITY_FOR = {
  [EHexActionType.ENTER]: 'canEnter',
} as const satisfies Record<TokenAction, string>;
type Capability = (typeof CAPABILITY_FOR)[TokenAction];

export interface ToolType {
  readonly capabilities?: Readonly<Partial<Record<Capability, boolean>>>;
  readonly actions?: Readonly<Partial<Record<EHexActionType.USE, unknown>>>;
}

export interface TargetType {
  readonly actions?: Readonly<Partial<Record<TokenAction, unknown>>>;
}

export function analyseInteraction(tool: ToolType, target: null): readonly 'USE'[];
export function analyseInteraction(tool: ToolType, target: TargetType): readonly TokenAction[];
export function analyseInteraction(
  { capabilities, actions }: ToolType,
  target: TargetType | null,
): readonly (TokenAction | 'USE')[] {
  if (!target) return actions?.[EHexActionType.USE] !== undefined ? [EHexActionType.USE] : [];
  return TOKEN_ACTIONS.filter(
    (action) =>
      capabilities?.[CAPABILITY_FOR[action]] === true && target.actions?.[action] !== undefined,
  );
}
