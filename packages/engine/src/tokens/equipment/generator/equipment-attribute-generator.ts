import { z } from 'zod';
import { tokenAttributeSchema, type TokenAttribute } from '../../token-schema';
import { countWeightsFor } from '../attribute-count-rules';
import { ATTRIBUTE_STREAM_LABELS } from './attribute-streams';
import type {
  AttributeGenerationContext,
  IAttributeGenerator,
  IAttributePoolFilter,
  IAttributeProfileProvider,
  ICountRoller,
  IValueRoller,
  IWeightedPicker,
  PoolEntry,
} from './generator-contracts';

export interface EquipmentAttributeGeneratorParts {
  profiles: IAttributeProfileProvider;
  pool: IAttributePoolFilter;
  counts: ICountRoller;
  picker: IWeightedPicker;
  values: IValueRoller;
}

const OUTPUT_SCHEMAS = new Map<number, ReturnType<typeof buildOutputSchema>>();

function buildOutputSchema(maxCount: number) {
  return z
    .array(tokenAttributeSchema)
    .max(maxCount)
    .refine(
      (attributes) =>
        new Set(attributes.map((attribute) => attribute.key)).size === attributes.length,
      'an attribute is generated twice',
    );
}

function generatedAttributesSchema(maxCount: number) {
  const cached = OUTPUT_SCHEMAS.get(maxCount);
  if (cached) return cached;
  const schema = buildOutputSchema(maxCount);
  OUTPUT_SCHEMAS.set(maxCount, schema);
  return schema;
}

export class EquipmentAttributeGenerator implements IAttributeGenerator {
  constructor(private readonly parts: EquipmentAttributeGeneratorParts) {}

  generate(ctx: AttributeGenerationContext): TokenAttribute[] {
    const profile = this.parts.profiles.profileFor(ctx.level);
    const pool = this.parts.pool.poolFor({
      profile,
      group: ctx.group,
      type: ctx.type,
      allowedKeys: ctx.allowedKeys,
      authoredKeys: ctx.authoredKeys,
    });
    const count = this.parts.counts.roll(
      {
        countWeights: countWeightsFor(profile, ctx.type.key),
        maxCount: profile.maxCount,
        poolSize: pool.length,
        isExact: ctx.type.tool !== null,
      },
      ctx.rng(ATTRIBUTE_STREAM_LABELS.count(ctx.tokenId)),
    );
    const picked = this.pick(pool, count, ctx);
    return generatedAttributesSchema(profile.maxCount).parse(picked);
  }

  private pick(pool: readonly PoolEntry[], count: number, ctx: AttributeGenerationContext) {
    const remaining = [...pool];
    const picked: TokenAttribute[] = [];
    for (let index = 0; index < count; index += 1) {
      const keys = new Set([
        ...(ctx.authoredKeys ?? []),
        ...picked.map((attribute) => attribute.key),
      ]);
      const open = remaining.filter((entry) =>
        (entry.requires ?? []).every((key) => keys.has(key)),
      );
      const chosen = this.parts.picker.pick(
        open.map((entry) => entry.weight),
        ctx.rng(ATTRIBUTE_STREAM_LABELS.pick(ctx.tokenId, index)),
      );
      if (chosen === null) break;
      const entry = open[chosen];
      remaining.splice(remaining.indexOf(entry), 1);
      const value = this.parts.values.roll(
        entry,
        ctx.rng(ATTRIBUTE_STREAM_LABELS.value(ctx.tokenId, entry.key)),
      );
      picked.push({ key: entry.key, value });
    }
    return picked;
  }
}
