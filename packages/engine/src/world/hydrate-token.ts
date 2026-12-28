import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { savedIdOf, savedLock } from './saved-token-fields';
import { squadInstanceOf, withSquadInstance } from '../squads/squad-instance';
import { normalizeHealthValue } from '../utils/combat/health-format';

export function hydrateToken(saved: THexobject): THexobject {
  const overrides: Record<string, any> = {};

  if (typeof saved.quantity === 'number') overrides.quantity = saved.quantity;
  overrides.container = saved.container;
  overrides.token = saved.token;

  if (saved.groupType === EHexobjectGroup.RESOURCE) {
    if (typeof saved.resource?.regrowMs === 'number') overrides.regrowMs = saved.resource.regrowMs;
    if (typeof saved.resource?.amount === 'number') overrides.amount = saved.resource.amount;
    if (typeof saved.resource?.isAvailable === 'boolean')
      overrides.isAvailable = saved.resource.isAvailable;
    if (typeof saved.resource?.regrowAt === 'number' || saved.resource?.regrowAt === null) {
      overrides.regrowAt = saved.resource.regrowAt;
    }
  }

  if (saved.groupType === EHexobjectGroup.TOOL) {
    if (typeof saved.tool?.durability === 'number') overrides.durability = saved.tool.durability;
    if (typeof saved.tool?.durabilityMax === 'number')
      overrides.durabilityMax = saved.tool.durabilityMax;
  }

  if (saved.groupType === EHexobjectGroup.CONSTRUCTION) {
    overrides.delveProfileId = saved.construction?.delveProfileId;
    overrides.transitionBoard = saved.construction?.transitionBoard;
    overrides.transitionCrossesDimension = saved.construction?.transitionCrossesDimension;
  }

  const built = HexObjectFactory.create(savedIdOf(saved), saved.hexobjectKey, overrides);

  switch (saved.groupType) {
    case EHexobjectGroup.CREATURE: {
      if ('creature' in built && 'creature' in saved) {
        built.creature.hp = normalizeHealthValue(saved.creature.hp ?? built.creature.hp);
        built.creature.hpMax = normalizeHealthValue(
          saved.creature.hpMax ?? built.creature.hpMax,
          0.1,
        );
        built.creature.attack = saved.creature.attack ?? built.creature.attack;
        built.creature.faction = saved.creature.faction ?? built.creature.faction;
        built.creature.visionRange = saved.creature.visionRange ?? built.creature.visionRange;
        withSquadInstance(built, squadInstanceOf(saved.creature));
      }
      break;
    }

    case EHexobjectGroup.CONSTRUCTION: {
      if ('construction' in built && 'construction' in saved) {
        built.construction.integrity = saved.construction.integrity ?? built.construction.integrity;
        built.construction.isLocked = savedLock(
          built.hexobjectKey,
          built.construction,
          saved.construction,
        );
      }
      break;
    }

    case EHexobjectGroup.EQUIPMENT: {
      if ('equipment' in built && 'equipment' in saved) {
        built.equipment.durability = saved.equipment.durability ?? built.equipment.durability;
        built.equipment.durabilityMax =
          saved.equipment.durabilityMax ?? built.equipment.durabilityMax;
      }
      break;
    }

    case EHexobjectGroup.RESOURCE:
    case EHexobjectGroup.TOOL:
    default:
      break;
  }

  return built;
}
