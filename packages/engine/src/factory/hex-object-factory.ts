import {
  EHexobjectGroup,
  type THexobject,
  type THexobjectPrototype,
} from '../abstraction/hexobject-abstraction';
import { containerStateSchema } from '../containers/container';
import { getPrototype } from '../content';
import { itemTokenSchema } from '../tokens/token-schema';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';

function isPieceCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

export class HexObjectFactory {
  static create(id: string, key: THexobjectKey, overrides?: Record<string, unknown>): THexobject {
    const proto: THexobjectPrototype = getPrototype(key);
    const base: THexobjectPrototype = structuredClone(proto);
    const built: THexobject = { ...base, id };

    if (overrides) {
      this.applyOverrides(built, overrides);
    }

    return built;
  }

  private static applyOverrides(obj: THexobject, overrides: Record<string, unknown>) {
    if (isPieceCount(overrides.quantity)) obj.quantity = overrides.quantity;
    if (overrides.container != null)
      obj.container = containerStateSchema.parse(overrides.container);
    if (overrides.token !== undefined) {
      const token = itemTokenSchema.parse(overrides.token);
      if (token.type !== obj.hexobjectKey) throw new Error('Token type differs from hexobject key');
      obj.token = token;
    }

    if (obj.groupType === EHexobjectGroup.RESOURCE) {
      if (typeof overrides.regrowMs === 'number') obj.resource.regrowMs = overrides.regrowMs;
      if (typeof overrides.amount === 'number') obj.resource.amount = overrides.amount;
      if (typeof overrides.isAvailable === 'boolean')
        obj.resource.isAvailable = overrides.isAvailable;
      if (typeof overrides.regrowAt === 'number' || overrides.regrowAt === null)
        obj.resource.regrowAt = overrides.regrowAt;
    }

    if (obj.groupType === EHexobjectGroup.TOOL) {
      if (typeof overrides.durability === 'number') obj.tool.durability = overrides.durability;
      if (typeof overrides.durabilityMax === 'number')
        obj.tool.durabilityMax = overrides.durabilityMax;
    }

    if (obj.groupType === EHexobjectGroup.CREATURE && obj.creature.squad) {
      if (typeof overrides.guards === 'string') obj.creature.guards = overrides.guards;
      const { visionRange } = overrides;
      if (typeof visionRange === 'number' && Number.isInteger(visionRange) && visionRange >= 0)
        obj.creature.visionRange = visionRange;
    }
    if (
      obj.groupType === EHexobjectGroup.CONSTRUCTION &&
      obj.hexobjectKey === HEXOBJECT_KEYS.DELVE_DESCENT &&
      typeof overrides.isLocked === 'boolean'
    )
      obj.construction.isLocked = overrides.isLocked;

    if (obj.groupType === EHexobjectGroup.CONSTRUCTION) {
      const { delveProfileId, transitionBoard, transitionCrossesDimension } = overrides;
      if (typeof delveProfileId === 'string') obj.construction.delveProfileId = delveProfileId;
      if (typeof transitionBoard === 'string') obj.construction.transitionBoard = transitionBoard;
      if (transitionCrossesDimension === true)
        obj.construction.transitionCrossesDimension = transitionCrossesDimension;
    }
  }
}
