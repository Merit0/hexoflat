import { EHexobjectGroup, THexobject } from '../abstraction/hexobject-abstraction';
import { EHexActionType } from '../enums/hex-action-type';
import { getPrototype, getMeta, type IHexobjectMeta } from '../content';
import { THeroToolKey } from '../content/equipment.content';

export interface ToolCapabilities {
  canPickup?: boolean;
  canEnter?: boolean;
  canUse?: boolean;
  canOpen?: boolean;
  canAttack?: boolean;
  canBlock?: boolean;
  canScout?: boolean;
}

export interface SquadActionOffer {
  actioType: 'ATTACK' | 'SCOUT';
  label: string;
  priority: number;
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

export function squadActions(
  cap: ToolCapabilities,
  obj: Extract<THexobject, { groupType: EHexobjectGroup.CREATURE }>,
): SquadActionOffer[] {
  if (!obj.creature.squad) return [];
  const actions: SquadActionOffer[] = [];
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
