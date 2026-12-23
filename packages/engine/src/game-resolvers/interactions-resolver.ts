import { EHexobjectGroup, IResourceTraits, THexobject } from '../abstraction/hexobject-abstraction';
import { EHexActionType } from '../enums/hex-action-type';
import { getPrototype, getMeta, type IHexobjectMeta } from '../content';
import { THeroToolKey } from '../content/equipment.content';
import { assertNever } from '../utils/assert-never';
import { toolActionOf } from '../tokens/tool-action';

export interface ToolCapabilities {
  canPickup?: boolean;
  canEnter?: boolean;
  canUse?: boolean;
  canOpen?: boolean;
  canAttack?: boolean;
  canBlock?: boolean;
  canScout?: boolean;
}

export type ResolvedActionType =
  'CUT' | 'TAKE' | 'MINE' | 'USE' | 'OPEN' | 'ENTER' | 'ATTACK' | 'SCOUT';

export interface EngineRouteDescriptor {
  name: string;
  params?: Record<string, string>;
}

export interface ResolvedAction {
  actioType: ResolvedActionType;
  label: string;
  priority: number;
  navigateTo?: EngineRouteDescriptor;
}

export function getToolCapabilities(toolKey: THeroToolKey): ToolCapabilities {
  const toolProto = getPrototype(toolKey);

  if (!toolProto) return {};

  if (toolProto.groupType !== EHexobjectGroup.TOOL) {
    if (toolProto.groupType === EHexobjectGroup.EQUIPMENT) {
      return {
        canAttack: toolProto.equipment.capabilities?.canAttack,
        canBlock: toolProto.equipment.capabilities?.canBlock,
      };
    }

    return {};
  }

  return toolProto.tool.capabilities ?? {};
}

function labelFromMeta(obj: THexobject, action: EHexActionType, fallback: string): string {
  const key = obj.hexobjectKey;
  if (!key) return fallback;

  const meta: IHexobjectMeta = getMeta(key);
  return meta?.actions?.[action]?.label ?? fallback;
}

function squadActions(
  cap: ToolCapabilities,
  obj: Extract<THexobject, { groupType: EHexobjectGroup.CREATURE }>,
): ResolvedAction[] {
  if (!obj.creature.squad) return [];
  const actions: ResolvedAction[] = [];
  if (cap.canAttack) {
    actions.push({
      actioType: 'ATTACK',
      label: labelFromMeta(obj, EHexActionType.ATTACK, 'Attack'),
      priority: 90,
    });
  }
  if (cap.canScout && !obj.creature.scouted && obj.creature.squad.members.length > 1) {
    actions.push({
      actioType: 'SCOUT',
      label: labelFromMeta(obj, EHexActionType.SCOUT, 'Scout'),
      priority: 80,
    });
  }
  return actions;
}

function constructionActions(
  cap: ToolCapabilities,
  toolKey: THeroToolKey,
  { hexobjectKey }: THexobject,
): ResolvedAction[] {
  const configured = getMeta(hexobjectKey)?.actions;
  const offers = [
    { type: EHexActionType.USE, allowed: cap.canUse, label: 'Use', priority: 95 },
    { type: EHexActionType.OPEN, allowed: cap.canOpen, label: 'Open', priority: 95 },
    { type: EHexActionType.ENTER, allowed: cap.canEnter, label: 'Enter', priority: 100 },
  ] as const;
  return offers.flatMap(({ type, allowed, label, priority }) => {
    const action = configured?.[type];
    if (!action || !allowed) return [];
    if (action.requiredTool && action.requiredTool !== toolKey) return [];
    return [{ actioType: type, label: action.label ?? label, priority }];
  });
}

export function resolveActions(toolKey: THeroToolKey, obj: THexobject): ResolvedAction[] {
  if (!obj.isInteractable) return [];

  const cap = getToolCapabilities(toolKey);
  const toolAction = toolActionOf(toolKey);
  const resolvedActions: ResolvedAction[] = [];

  switch (obj.groupType) {
    case EHexobjectGroup.RESOURCE: {
      if (!obj.resource.isAvailable) break;

      const traits: IResourceTraits = obj.resource.traits ?? {};

      if (toolAction === EHexActionType.CUT && traits.cuttable) {
        resolvedActions.push({
          actioType: 'CUT',
          label: labelFromMeta(obj, EHexActionType.CUT, 'Chop'),
          priority: 90,
        });
      }

      if (cap.canPickup && traits.pickable) {
        resolvedActions.push({
          actioType: 'TAKE',
          label: labelFromMeta(obj, EHexActionType.TAKE, 'Take'),
          priority: 80,
        });
      }

      if (toolAction === EHexActionType.MINE && traits.mineable) {
        resolvedActions.push({
          actioType: 'MINE',
          label: labelFromMeta(obj, EHexActionType.MINE, 'Mine'),
          priority: 85,
        });
      }

      break;
    }

    case EHexobjectGroup.LOOT: {
      const amount = obj.loot?.amount ?? 0;
      if (amount <= 0) break;
      if (!cap.canPickup) break;

      resolvedActions.push({
        actioType: 'TAKE',
        label: labelFromMeta(obj, EHexActionType.TAKE, 'Take'),
        priority: 90,
      });
      break;
    }
    case EHexobjectGroup.EQUIPMENT:
    case EHexobjectGroup.TOOL: {
      if (!cap.canPickup) break;

      resolvedActions.push({
        actioType: 'TAKE',
        label: labelFromMeta(obj, EHexActionType.TAKE, 'Take'),
        priority: 90,
      });
      break;
    }

    case EHexobjectGroup.CREATURE:
      resolvedActions.push(...squadActions(cap, obj));
      break;

    case EHexobjectGroup.CONSTRUCTION:
      resolvedActions.push(...constructionActions(cap, toolKey, obj));
      break;

    case EHexobjectGroup.HERO:
      break;

    default:
      return assertNever(obj, `Unhandled groupType in resolveActions: ${String(obj)}`);
  }

  resolvedActions.sort((a, b) => b.priority - a.priority);
  return resolvedActions;
}
