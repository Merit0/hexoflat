import { EHexActionType } from '../enums/hex-action-type';
import { TOKEN_ACTIONS, type TokenAction } from '../enums/hex-action-type';

const CAPABILITY_FOR = {
  [EHexActionType.ENTER]: 'canEnter',
  [EHexActionType.TAKE]: 'canPickup',
} as const satisfies Record<TokenAction, string>;
type Capability = (typeof CAPABILITY_FOR)[TokenAction];

export interface ToolType {
  readonly kind?: string;
  readonly capabilities?: Readonly<Partial<Record<Capability, boolean>>>;
}

export interface TargetType {
  readonly actions?: Readonly<Partial<Record<TokenAction, { readonly requiredTool?: string }>>>;
}

export function analyseInteraction(
  { kind, capabilities }: ToolType,
  target: TargetType,
): readonly TokenAction[] {
  return TOKEN_ACTIONS.filter((action) => {
    const offered = target.actions?.[action];
    if (!offered || capabilities?.[CAPABILITY_FOR[action]] !== true) return false;
    return offered.requiredTool === undefined || offered.requiredTool === kind;
  });
}
