import type { BaseItemDefinition } from '../base-item';
import type { ItemTypeDefinition } from '../token-content-schema';
import type { UniqueTokenDefinition } from '../unique-schema';
import type { AttributeProfile, AttributeProfiles } from './attribute-profile-schema';
import type { EquipmentAttributeDefinition } from './equipment-attribute-schema';
import { attributeGeneratable } from './equipment-content-rules';
import { ATTRIBUTE_PROFILE_TIERS } from './equipment-keys';

type CountedType = Pick<ItemTypeDefinition, 'key' | 'tool' | 'group'>;

export interface CountedItem {
  readonly name: string;
  readonly type: CountedType;
  readonly allowed?: readonly string[];
  readonly authored?: readonly string[];
}

export function countWeightsFor(profile: AttributeProfile, typeKey: string): readonly number[] {
  const { countWeights, countWeightsByType = {} } = profile;
  return Object.hasOwn(countWeightsByType, typeKey) ? countWeightsByType[typeKey] : countWeights;
}

function eligibleCount(
  profile: AttributeProfile,
  attributes: readonly EquipmentAttributeDefinition[],
  { type, allowed, authored = [] }: CountedItem,
): number {
  const { group } = type;
  if (!group) return 0;
  return attributes.filter(
    (attribute) =>
      profile.attributes[attribute.key]?.weight[group] !== undefined &&
      attributeGeneratable(attribute, type) &&
      (!allowed || allowed.includes(attribute.key)) &&
      !authored.includes(attribute.key),
  ).length;
}

export function attributeCountFailures(
  profiles: AttributeProfiles,
  attributes: readonly EquipmentAttributeDefinition[],
  items: readonly CountedItem[],
): string[] {
  return ATTRIBUTE_PROFILE_TIERS.flatMap((tier) =>
    items.flatMap((item) => {
      const profile = profiles[tier];
      const wanted = countWeightsFor(profile, item.type.key).findLastIndex((weight) => weight > 0);
      const eligible = eligibleCount(profile, attributes, item);
      if (wanted <= eligible) return [];
      return [
        `ATTRIBUTE_COUNT_UNSATISFIABLE: ${tier}: ${item.name} can ask for ${wanted} attributes, ${eligible} can roll`,
      ];
    }),
  );
}

export function countTypeFailures(
  profiles: AttributeProfiles,
  types: readonly Pick<ItemTypeDefinition, 'key'>[],
): string[] {
  const known = new Set(types.map(({ key }) => key));
  return ATTRIBUTE_PROFILE_TIERS.flatMap((tier) =>
    Object.keys(profiles[tier].countWeightsByType ?? {})
      .filter((key) => !known.has(key))
      .map((key) => `${tier}: countWeightsByType names unknown type ${key}`),
  );
}

export function countedTools(
  types: readonly CountedType[],
  baseItems: readonly BaseItemDefinition[],
  uniques: readonly UniqueTokenDefinition[],
): CountedItem[] {
  return types
    .filter(({ tool }) => tool !== null)
    .flatMap((type) => [
      { name: `type ${type.key}`, type },
      ...baseItems
        .filter((base) => base.type === type.key && base.attributes)
        .map((base) => ({ name: `base item ${base.key}`, type, allowed: base.attributes })),
      ...uniques
        .filter((unique) => unique.type === type.key)
        .map((unique) => ({
          name: `unique ${unique.key}`,
          type,
          authored: unique.authoredAttributes.map(({ attribute }) => attribute),
        })),
    ]);
}
