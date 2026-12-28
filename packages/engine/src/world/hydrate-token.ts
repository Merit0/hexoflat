import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { getPrototype } from '../content/content-accessors';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { assertNever } from '../utils/assert-never';
import { ownsItsLock, type SavedToken } from './token-state';

type OfGroup<T, G extends EHexobjectGroup> = Extract<T, { groupType: G }>;

function builtAs<G extends EHexobjectGroup>(
  { id, hexobjectKey }: SavedToken,
  groupType: G,
): OfGroup<THexobject, G> {
  const built = HexObjectFactory.create(id, hexobjectKey);
  const isOfGroup = (token: THexobject): token is OfGroup<THexobject, G> =>
    token.groupType === groupType;
  if (!isOfGroup(built))
    throw new Error(`TOKEN_GROUP_MISMATCH: ${hexobjectKey} is no ${groupType}`);
  return built;
}

export function hydrateToken(saved: SavedToken): THexobject {
  const { isInteractable, collision } = getPrototype(saved.hexobjectKey);
  return withState({ ...saved, isInteractable, collision });
}

function withState(state: SavedToken): THexobject {
  switch (state.groupType) {
    case EHexobjectGroup.HERO:
      return { ...builtAs(state, state.groupType), ...state };
    case EHexobjectGroup.RESOURCE: {
      const built = builtAs(state, state.groupType);
      return { ...built, ...state, resource: { ...built.resource, ...state.resource } };
    }
    case EHexobjectGroup.LOOT: {
      const built = builtAs(state, state.groupType);
      return { ...built, ...state, loot: { ...built.loot, ...state.loot } };
    }
    case EHexobjectGroup.CREATURE: {
      const built = builtAs(state, state.groupType);
      return { ...built, ...state, creature: { ...built.creature, ...state.creature } };
    }
    case EHexobjectGroup.TOOL: {
      const built = builtAs(state, state.groupType);
      return { ...built, ...state, tool: { ...built.tool, ...state.tool } };
    }
    case EHexobjectGroup.CONSTRUCTION: {
      const built = builtAs(state, state.groupType);
      const construction = { ...built.construction, ...state.construction };
      if (ownsItsLock(built)) return { ...built, ...state, construction };
      const { isLocked } = built.construction;
      return { ...built, ...state, construction: { ...construction, isLocked } };
    }
    case EHexobjectGroup.EQUIPMENT: {
      const built = builtAs(state, state.groupType);
      return { ...built, ...state, equipment: { ...built.equipment, ...state.equipment } };
    }
    default:
      return assertNever(state);
  }
}
