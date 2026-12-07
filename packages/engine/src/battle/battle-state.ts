import { z } from 'zod';
import { locationDimensionSchema } from '../dimensions/dimensions';
import { containerStateSchema } from '../containers/container';
import { refineTokenEntry } from '../tokens/token-entry';
import { itemTokenSchema } from '../tokens/token-schema';
import { dropContextSchema } from '../tokens/drop-context';
import { basisPointsSchema, mapTierSchema } from '../tokens/token-keys';
import { battlefieldBiomeSchema } from './battlefield';
import { readLegacyBattleCoordinates } from './legacy-battle-coordinates';

export const hexCoordinatesSchema = z.object({
  columnIndex: z.number().int(),
  rowIndex: z.number().int(),
});

export const BATTLE_TERRAINS = ['floor', 'wall', 'rubble', 'ledge', 'oil', 'saw'] as const;
export const battleTerrainSchema = z.enum(BATTLE_TERRAINS);
export type BattleTerrain = z.infer<typeof battleTerrainSchema>;

export const BATTLE_SIDES = ['heroes', 'enemies'] as const;
export const battleSideSchema = z.enum(BATTLE_SIDES);
export type BattleSide = z.infer<typeof battleSideSchema>;

export const BATTLE_HANDS = ['right', 'left'] as const;
export const battleHandSchema = z.enum(BATTLE_HANDS);
export type BattleHand = z.infer<typeof battleHandSchema>;

export const battleItemSchema = z.object({
  key: z.string().min(1),
  token: itemTokenSchema.optional(),
  power: z.number().int().min(0).optional(),
  shieldCapacity: z.number().int().min(0).optional(),
  heal: z.number().int().positive().optional(),
  usePrice: z.number().int().positive().optional(),
  range: z.object({ min: z.number().int().min(1), max: z.number().int().min(1) }).optional(),
});
export type BattleItem = z.infer<typeof battleItemSchema>;

export const battleEquipmentSchema = z.object({
  key: z.string().min(1),
  token: itemTokenSchema.optional(),
});
export type BattleEquipment = z.infer<typeof battleEquipmentSchema>;

export const battleCreatureSchema = z.object({
  id: z.string().min(1),
  side: battleSideSchema,
  kind: z.string().min(1),
  pos: hexCoordinatesSchema,
  hp: z.number().int().min(0),
  maxHp: z.number().int().positive(),
  weight: z.number().int().min(0),
  force: z.number().int().min(0),
  hands: z.object({ right: battleItemSchema.nullable(), left: battleItemSchema.nullable() }),
  bag: z.array(battleItemSchema).default([]),
  equipment: z.array(battleEquipmentSchema).optional(),
  trophyBonus: z.number().int().min(0).max(2).optional(),
});
export type BattleCreature = z.infer<typeof battleCreatureSchema>;

export const pendingStrikeSchema = z.object({
  id: z.string().min(1),
  attackerId: z.string().min(1),
  targetId: z.string().min(1),
  fromHex: hexCoordinatesSchema,
  ring: z.array(hexCoordinatesSchema),
  power: z.number().int().min(0),
});
export type PendingStrike = z.infer<typeof pendingStrikeSchema>;

export const undoStepSchema = z.object({
  from: hexCoordinatesSchema,
  to: hexCoordinatesSchema,
  cost: z.number().int().min(0),
});
export type UndoStep = z.infer<typeof undoStepSchema>;

export const boulderSchema = z.object({ id: z.string().min(1), pos: hexCoordinatesSchema });
export type Boulder = z.infer<typeof boulderSchema>;

export const TASK_KINDS = ['saw', 'push'] as const;
export const taskKindSchema = z.enum(TASK_KINDS);
export type TaskKind = z.infer<typeof taskKindSchema>;

export const battleTaskSchema = z.object({
  id: z.string().min(1),
  kind: taskKindSchema,
  creatureId: z.string().min(1),
  question: z.object({
    operation: z.enum(['multiply', 'divide']),
    lhs: z.number().int(),
    rhs: z.number().int(),
  }),
  options: z.array(z.number().int()).length(4),
  answer: z.number().int(),
  issuedAtMs: z.number().int().min(0),
  deadlineMs: z.number().int().min(0),
  targetId: z.string().optional(),
  backHex: hexCoordinatesSchema.optional(),
  pusherHex: hexCoordinatesSchema.optional(),
});
export type BattleTask = z.infer<typeof battleTaskSchema>;

export const BATTLE_PHASES = ['defend', 'act', 'ended'] as const;
export const battlePhaseSchema = z.enum(BATTLE_PHASES);
export type BattlePhase = z.infer<typeof battlePhaseSchema>;

export const battleOutcomeSchema = z.enum(['victory', 'defeat']);
export type BattleOutcome = z.infer<typeof battleOutcomeSchema>;

export const reactionSchema = z.object({
  stage: z.enum(['block', 'aim']),
  attackerId: z.string().min(1),
  defenderId: z.string().min(1),
  hand: battleHandSchema,
  ranged: z.boolean().default(false),
  deadlineMs: z.number().int().min(0),
  shields: z.array(hexCoordinatesSchema),
  resume: z.object({
    phase: battlePhaseSchema,
    turnWill: z.number().int().min(0),
    placedShields: z.array(hexCoordinatesSchema),
    struckHands: z.array(battleHandSchema),
    undo: z.array(undoStepSchema),
  }),
});
export type BattleReaction = z.infer<typeof reactionSchema>;

export const graveSchema = z.object({
  hex: hexCoordinatesSchema,
  tables: z.array(z.string().min(1)),
  dimensions: z.array(locationDimensionSchema).optional(),
  examined: z.boolean(),
  trophyBonuses: z.array(z.number().int().min(0).max(2)).optional(),
  container: containerStateSchema.optional(),
});
export type Grave = z.infer<typeof graveSchema>;

export const groundItemSchema = z
  .object({
    hex: hexCoordinatesSchema,
    itemKey: z.string().min(1),
    amount: z.number().int().min(1),
    token: itemTokenSchema.optional(),
  })
  .superRefine(refineTokenEntry((item) => item.itemKey));
export type GroundItem = z.infer<typeof groundItemSchema>;

export const collectSchema = z.object({
  graves: z.array(graveSchema),
  items: z.array(groundItemSchema),
});
export type CollectState = z.infer<typeof collectSchema>;

export const battleTokenSecretSchema = z.strictObject({
  seed: z.string().min(1),
  mapId: z.string().min(1),
});
export type BattleTokenSecret = z.infer<typeof battleTokenSecretSchema>;

export const battlePlacementSchema = z.strictObject({
  biome: battlefieldBiomeSchema,
  direction: z.strictObject({ x: z.number(), y: z.number() }),
  ambush: z.boolean(),
});
export type BattlePlacement = z.infer<typeof battlePlacementSchema>;

export const battleStateSchema = z.preprocess(
  readLegacyBattleCoordinates,
  z.object({
    id: z.string().min(1),
    seed: z.string().min(1),
    board: z.record(z.string(), battleTerrainSchema),
    creatures: z.array(battleCreatureSchema).min(2),
    round: z.number().int().min(0),
    draws: z.record(z.string(), z.number().int().positive()),
    order: z.array(z.string()),
    turnIndex: z.number().int().min(0),
    activeId: z.string(),
    phase: battlePhaseSchema,
    turnWill: z.number().int().min(0),
    stance: z.record(z.string(), z.number().int().min(0)),
    struckHands: z.array(battleHandSchema),
    placedShields: z.array(hexCoordinatesSchema),
    wounds: z.record(z.string(), z.array(hexCoordinatesSchema)).default({}),
    pending: z.array(pendingStrikeSchema),
    reaction: reactionSchema.optional(),
    undo: z.array(undoStepSchema),
    strikeSeq: z.number().int().min(0),
    boulders: z.array(boulderSchema).default([]),
    task: battleTaskSchema.optional(),
    taskSeq: z.number().int().min(0).default(0),
    advantage: battleSideSchema.optional(),
    outcome: battleOutcomeSchema.optional(),
    taskHistory: z.record(z.string(), z.array(z.boolean())).optional(),
    turnClockMs: z.number().int().min(0).optional(),
    lootEnabled: z.boolean().optional(),
    fallen: z.array(z.string()).optional(),
    collect: collectSchema.optional(),
    dropContext: dropContextSchema.optional(),
    enemyLootTiers: z.record(z.string(), mapTierSchema).optional(),
    tokenSecret: battleTokenSecretSchema,
    critOverride: z.strictObject({ heroBaseCrit: z.number().int().min(0).max(100) }).optional(),
    uniqueDropOverride: z.strictObject({ chanceBp: basisPointsSchema }).optional(),
    placement: battlePlacementSchema.optional(),
  }),
);
export type BattleState = z.infer<typeof battleStateSchema>;

export const battleSetupSchema = z.object({
  id: z.string().min(1),
  seed: z.string().min(1),
  board: z.record(z.string(), battleTerrainSchema),
  creatures: z.array(battleCreatureSchema).min(2),
  boulders: z.array(boulderSchema).default([]),
  advantage: battleSideSchema.optional(),
  taskHistory: z.record(z.string(), z.array(z.boolean())).optional(),
  tokenSecret: battleTokenSecretSchema,
});
export type BattleSetup = z.infer<typeof battleSetupSchema>;
export type BattleSetupInput = z.input<typeof battleSetupSchema>;
export type BattleLayoutInput = Omit<BattleSetupInput, 'tokenSecret'>;
