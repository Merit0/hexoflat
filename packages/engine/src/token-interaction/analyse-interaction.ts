import {
  EHexActionType,
  HAND_ACTIONS,
  TOKEN_ACTIONS,
  type HandAction,
  type TokenAction,
} from '../enums/hex-action-type';

const CAPABILITY_FOR = {
  [EHexActionType.ENTER]: 'canEnter',
  [EHexActionType.TAKE]: 'canPickup',
  [EHexActionType.OPEN]: 'canOpen',
} as const satisfies Record<HandAction, string>;
type Capability = (typeof CAPABILITY_FOR)[HandAction];

export interface ToolType {
  readonly kind?: string;
  readonly capabilities?: Readonly<Partial<Record<Capability, boolean>>>;
  readonly toolAction?: EHexActionType | null;
}

export interface TargetType {
  readonly actions?: Readonly<Partial<Record<TokenAction, { readonly requiredTool?: string }>>>;
  readonly hasBack?: boolean;
}

function isHandAction(action: TokenAction): action is HandAction {
  return HAND_ACTIONS.some((known) => known === action);
}

function sharesAction(tool: ToolType, target: TargetType, action: TokenAction): boolean {
  return isHandAction(action)
    ? tool.capabilities?.[CAPABILITY_FOR[action]] === true
    : target.hasBack === true && tool.toolAction === action;
}

export function analyseInteraction(tool: ToolType, target: TargetType): readonly TokenAction[] {
  return TOKEN_ACTIONS.filter((action) => {
    const offered = target.actions?.[action];
    if (!offered || !sharesAction(tool, target, action)) return false;
    return offered.requiredTool === undefined || offered.requiredTool === tool.kind;
  });
}
