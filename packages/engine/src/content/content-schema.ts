import { sharedWithSchema } from '../dimensions/availability';
import { dimensionSchema, locationDimensionSchema } from '../dimensions/dimensions';
import { validateContentDimension } from './content-dimension';
import { dropContextSchema } from '../tokens/drop-context';
import { z } from 'zod';
import {
  EChestType,
  ETokenType,
  EHexCollision,
  EHexobjectGroup,
} from '../abstraction/hexobject-abstraction';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { TOKEN_UNKNOWN_KEY, isContentKey } from './content-keys';
import { EHexActionType } from '../enums/hex-action-type';
import { MAX_EQUIPMENT_HEARTS } from '../combat/heart-slots';
import { EntryRequirementSchema, type EntryRequirement } from './entry-requirement';
import { TransitionContractSchema, type TransitionContract } from './transition-contract';
import { TREASURE_SEEKER_MAP_KEY } from '../registry/quest-map-key';
import type { TToolKeys } from './tools.content';
import { CELL_TYPE_IDS } from '../boards/cell-type';

export const hexobjectKeySchema = z.string().refine(isContentKey, { message: TOKEN_UNKNOWN_KEY });

export const actionDestinationSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('WORLD'), transition: TransitionContractSchema.optional() }),
  z.object({ type: z.literal('QUEST'), mapKey: z.literal(TREASURE_SEEKER_MAP_KEY) }),
  z.object({ type: z.literal('BATTLE') }),
  z.strictObject({ type: z.literal('HERO_PORTAL') }),
]);

export type ActionDestination = z.infer<typeof actionDestinationSchema>;

const MAX_WILL_COST = 5;
const MAX_WILL_COST_OF: Readonly<Record<string, number>> = { [EHexActionType.USE]: 10 };

const actionConfigSchema = z.object({
  label: z.string(),
  durationMs: z.number().optional(),
  requiredTool: hexobjectKeySchema.optional(),
  willCost: z.number().int().min(0).optional(),
  destination: actionDestinationSchema.optional(),
});

const actionsSchema = z.record(z.string(), actionConfigSchema).superRefine((actions, context) => {
  for (const [action, { willCost = 0 }] of Object.entries(actions)) {
    const maximum = MAX_WILL_COST_OF[action] ?? MAX_WILL_COST;
    if (willCost <= maximum) continue;
    context.addIssue({
      code: 'too_big',
      origin: 'number',
      maximum,
      inclusive: true,
      input: willCost,
      path: [action, 'willCost'],
    });
  }
});

const enterSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('WORLD'),
    transition: TransitionContractSchema.optional(),
    requires: z.array(EntryRequirementSchema).min(1).optional(),
  }),
  z.strictObject({
    type: z.literal('HERO_PORTAL'),
    requires: z.array(EntryRequirementSchema).min(1).optional(),
  }),
]);

const healSchema = z.object({
  amountPerTick: z.number(),
  radius: z.number().optional(),
});

export const OBJECT_TAGS = [
  'resource',
  'treasure',
  'rare',
  'rest',
  'enemy',
  'portal',
  'blocker',
  'barrier',
  'challenge',
] as const;
export const objectTagSchema = z.enum(OBJECT_TAGS);
export type ObjectTag = z.infer<typeof objectTagSchema>;

export const battleCapabilitiesSchema = z.strictObject({
  blocks: z.boolean().optional(),
  pushable: z.strictObject({ weight: z.number().int().min(0) }).optional(),
  hazard: z.boolean().optional(),
});
export type BattleCapabilities = z.infer<typeof battleCapabilitiesSchema>;

const tokenPlacementSchema = z.strictObject({
  terrain: z.enum(['PASSABLE', ...CELL_TYPE_IDS]).optional(),
  avoidExit: z.boolean().optional(),
});

const tokenStackSchema = z.strictObject({ max: z.number().int().positive() });

const tokenBackSchema = z.strictObject({
  type: z.literal('TOKEN'),
  hexobjectKey: hexobjectKeySchema,
});

const twoSidedSchema = z.strictObject({
  back: z.discriminatedUnion('type', [
    tokenBackSchema,
    z.strictObject({ type: z.literal('POOL'), poolId: z.string().min(1) }),
  ]),
});

export const backOutcomeSchema = z.discriminatedUnion('type', [
  tokenBackSchema,
  z.strictObject({ type: z.literal('EMPTY') }),
]);

const outcomeInitialStateSchema = z.strictObject({
  construction: z.strictObject({ delveProfileId: z.string().min(1) }),
});

export const backLifecycleSchema = z.strictObject({ consumeOn: z.literal('SUCCESSFUL_RETURN') });

const poolOutcomeSchema = z.discriminatedUnion('type', [
  tokenBackSchema.extend({
    initialState: outcomeInitialStateSchema.optional(),
    lifecycle: backLifecycleSchema.optional(),
  }),
  z.strictObject({ type: z.literal('EMPTY') }),
]);
export type TPoolOutcome = z.infer<typeof poolOutcomeSchema>;

export const MAX_POOL_WEIGHT = 2 ** 32;

export const backPoolSchema = z.strictObject({
  entries: z
    .array(z.strictObject({ weight: z.number().int().positive(), outcome: poolOutcomeSchema }))
    .min(1)
    .refine((entries) => entries.reduce((sum, { weight }) => sum + weight, 0) <= MAX_POOL_WEIGHT, {
      message: 'POOL_WEIGHT_TOO_LARGE',
    }),
});
export type TBackPool = z.infer<typeof backPoolSchema>;

const baseContentFields = {
  hexobjectKey: hexobjectKeySchema,
  dimension: dimensionSchema,
  sharedWith: sharedWithSchema.optional(),
  tags: z.array(objectTagSchema).optional(),
  isInteractable: z.boolean(),
  collision: z.enum(EHexCollision),
  actorStands: z.boolean().optional(),
  placement: tokenPlacementSchema.optional(),
  stack: tokenStackSchema.optional(),
  twoSided: twoSidedSchema.optional(),
  spritePath: z.string().optional(),
  remainsSpritePath: z.string().optional(),
  alwaysVisible: z.boolean().optional(),
  tileBackground: z.string().optional(),
  description: z.string().optional(),

  title: z.string(),
  subtitle: z.string().optional(),
  actions: actionsSchema.optional(),
  enter: enterSchema.optional(),
  heal: healSchema.optional(),
  coinPrice: z.number().int().positive().optional(),
  battle: battleCapabilitiesSchema.optional(),
};

const itemTokenTypeSchema = z.object({
  kind: z.enum(ETokenType),
  boss: z.boolean().optional(),
});

const weightSchema = z.number().nonnegative();

export const lootSchema = z.object({
  name: z.string().optional(),
  amount: z.number().int().positive().optional(),
  tokenType: itemTokenTypeSchema.optional(),
  usePrice: z.number().int().positive().optional(),
  traits: z
    .object({
      stackable: z.boolean().optional(),
      maxStack: z.number().int().positive().optional(),
      stackKey: hexobjectKeySchema.optional(),
      weightKG: weightSchema,
    })
    .refine(({ stackable, maxStack }) => stackable || maxStack === undefined, {
      path: ['maxStack'],
      message: 'MAX_STACK_WITHOUT_STACKABLE',
    }),
});

export const squadSchema = z.object({
  members: z.array(z.string().regex(/^[a-z0-9-]+$/)).min(1),
  watcher: z.boolean(),
  boss: z.boolean(),
  battlefieldBiome: z.enum(['crypt']),
  tableRule: z.string(),
});

export const creatureSchema = z.object({
  name: z.string(),
  hp: z.number(),
  hpMax: z.number(),
  attack: z.number(),
  faction: z.enum(['neutral', 'enemy', 'friendly']).optional(),
  visionRange: z.number().optional(),
  squad: squadSchema.optional(),
});

export const toolSchema = z.object({
  attackMultiplier: z.number().optional(),
  defense: z.number().optional(),
  tokenType: itemTokenTypeSchema.optional(),
  capabilities: z.object({
    canPickup: z.boolean().optional(),
    canEnter: z.boolean().optional(),
    canUse: z.boolean().optional(),
    canOpen: z.boolean().optional(),
    canAttack: z.boolean().optional(),
    canBlock: z.boolean().optional(),
    canScout: z.boolean().optional(),
  }),
  traits: z.object({ weightKG: weightSchema }),
});

export const constructionSchema = z.object({
  integrity: z.number(),
  isLocked: z.boolean().optional(),
  chestType: z.enum(EChestType).optional(),
  lootTableId: z.string().min(1).optional(),
});

const weaponSchema = z.object({
  attackMultiplier: z.number().optional(),
  radius: z.number().int().min(1).optional(),
});

export const equipmentSchema = z.object({
  durability: z.number(),
  durabilityMax: z.number(),
  defense: z.number().optional(),
  hearts: z.number().int().min(0).max(MAX_EQUIPMENT_HEARTS).optional(),
  tokenType: itemTokenTypeSchema.optional(),
  capabilities: z
    .object({
      canAttack: z.boolean().optional(),
      canBlock: z.boolean().optional(),
    })
    .optional(),
  traits: z.object({ weightKG: weightSchema.optional() }).optional(),
});

const ResourceContentSchema = z.object({
  ...baseContentFields,
  groupType: z.literal(EHexobjectGroup.RESOURCE),
});

const LootContentSchema = z
  .object({
    ...baseContentFields,
    groupType: z.literal(EHexobjectGroup.LOOT),
    loot: lootSchema,
  })
  .refine(({ hexobjectKey, loot }) => (loot.traits.stackKey ?? hexobjectKey) === hexobjectKey, {
    path: ['loot', 'traits', 'stackKey'],
    message: 'STACK_KEY_MISMATCH',
  })
  .refine(
    ({ actions, loot }) => {
      const use = actions?.[EHexActionType.USE];
      return !use || loot.usePrice === undefined || loot.usePrice === (use.willCost ?? 0);
    },
    { path: ['loot', 'usePrice'], message: 'USE_PRICE_MISMATCH' },
  );

const CreatureContentSchema = z.object({
  ...baseContentFields,
  dimension: locationDimensionSchema,
  groupType: z.literal(EHexobjectGroup.CREATURE),
  creature: creatureSchema,
});

const HeroContentSchema = z.object({
  ...baseContentFields,
  dimension: locationDimensionSchema,
  groupType: z.literal(EHexobjectGroup.HERO),
  stack: z.never().optional(),
  twoSided: z.never().optional(),
});

const ToolContentSchema = z.object({
  ...baseContentFields,
  groupType: z.literal(EHexobjectGroup.TOOL),
  tool: toolSchema,
});

const ConstructionContentSchema = z.object({
  ...baseContentFields,
  groupType: z.literal(EHexobjectGroup.CONSTRUCTION),
  construction: constructionSchema,
});

const EquipmentContentSchema = z.object({
  ...baseContentFields,
  groupType: z.literal(EHexobjectGroup.EQUIPMENT),
  equipment: equipmentSchema,
  weapon: weaponSchema.optional(),
});

export const ContentDefinitionSchema = z
  .discriminatedUnion('groupType', [
    ResourceContentSchema,
    LootContentSchema,
    CreatureContentSchema,
    HeroContentSchema,
    ToolContentSchema,
    ConstructionContentSchema,
    EquipmentContentSchema,
  ])
  .superRefine(validateContentDimension);

export type TContentDefinition = z.infer<typeof ContentDefinitionSchema>;
export type TContentEntry = z.input<typeof ContentDefinitionSchema>;
export type TContentEntries = Readonly<Record<string, TContentEntry>>;

const traderStockRangeSchema = z
  .object({
    key: hexobjectKeySchema,
    min: z.number().int().positive(),
    max: z.number().int().positive(),
  })
  .strict();

export const traderDefinitionSchema = z
  .object({
    key: z.string().regex(/^[a-z0-9-]+$/),
    title: z.string(),
    line: z.string(),
    portraitPath: z.string(),
    stallHexobjectKey: hexobjectKeySchema,
    sellRate: z
      .object({ num: z.number().int().positive(), den: z.number().int().positive() })
      .strict(),
    dropContext: dropContextSchema.optional(),
    goodsSlots: z.number().int().positive(),
    buybackSlots: z.number().int().positive(),
    refresh: z
      .object({ baseWill: z.number().int().positive(), factor: z.number().int().min(1) })
      .strict(),
    guaranteed: z.array(traderStockRangeSchema),
    pool: z.array(traderStockRangeSchema.extend({ weight: z.number().int().positive() }).strict()),
    rolls: z.number().int().nonnegative(),
    discounts: z
      .object({
        chancePct: z.number().int().min(0).max(100),
        percents: z.array(z.number().int().min(1).max(99)).min(1),
        maxGoods: z.number().int().positive(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type TTraderDefinition = z.infer<typeof traderDefinitionSchema>;

export interface IHexobjectMeta {
  key: THexobjectKey;
  title: string;
  subtitle?: string;
  actions?: Partial<
    Record<
      EHexActionType,
      {
        label: string;
        durationMs?: number;
        requiredTool?: TToolKeys;
        willCost?: number;
        destination?: ActionDestination;
      }
    >
  >;
  traits?: {
    stackable?: boolean;
    stackKey?: string;
    maxStack?: number;
    weightKG?: number;
  };
  enter?: { requires?: EntryRequirement[] } & (
    { type: 'WORLD'; transition?: TransitionContract } | { type: 'HERO_PORTAL' }
  );
  heal?: { amountPerTick: number; radius?: number };
}
