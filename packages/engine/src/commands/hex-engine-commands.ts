import { z } from 'zod';
import { KnowledgeCommandSchema, type KnowledgeCommand } from '../knowledge/commands';
import {
  AutoPlaceItemCommandSchema,
  ConsumeItemCommandSchema,
  GrantItemCommandSchema,
  type ConsumeItemCommand,
  type GrantItemCommand,
  MoveItemCommandSchema,
  SortStashCommandSchema,
  StoreResourcesCommandSchema,
  UnlockStashChestCommandSchema,
  type InventoryCommand,
} from '../inventory/inventory-commands';
import { SACRIFICE_OPTION_IDS } from '../skills/sacrifice-rules';
import { skillIdSchema } from '../skills/skill-content';
import { LOCATION_KEYS } from '../registry/location-key';

export const hexCoordinatesSchema = z.object({
  columnIndex: z.number(),
  rowIndex: z.number(),
});

export const MoveHeroCommandSchema = z.object({
  type: z.literal('MOVE_HERO'),
  payload: z.object({
    heroId: z.string(),
    target: hexCoordinatesSchema,
  }),
});
export type MoveHeroCommand = z.infer<typeof MoveHeroCommandSchema>;

export const CrossExitCommandSchema = z.object({
  type: z.literal('CROSS_EXIT'),
  payload: z.object({
    heroId: z.string(),
    from: z.enum(LOCATION_KEYS),
  }),
});
export type CrossExitCommand = z.infer<typeof CrossExitCommandSchema>;

export const SacrificeToSkillCommandSchema = z.object({
  type: z.literal('SACRIFICE_TO_SKILL'),
  payload: z.object({
    heroId: z.string(),
    revision: z.number().int().nonnegative(),
    skillId: skillIdSchema,
    option: z.enum(SACRIFICE_OPTION_IDS),
  }),
});
export type SacrificeToSkillCommand = z.infer<typeof SacrificeToSkillCommandSchema>;

export const ResetSkillsCommandSchema = z.object({
  type: z.literal('RESET_SKILLS'),
  payload: z.object({
    heroId: z.string(),
    revision: z.number().int().nonnegative(),
  }),
});
export type ResetSkillsCommand = z.infer<typeof ResetSkillsCommandSchema>;

export type HexEngineCommand =
  | MoveHeroCommand
  | CrossExitCommand
  | KnowledgeCommand
  | SacrificeToSkillCommand
  | ResetSkillsCommand
  | InventoryCommand
  | GrantItemCommand
  | ConsumeItemCommand;

export const HEX_ENGINE_COMMAND_SCHEMAS: Record<
  HexEngineCommand['type'],
  z.ZodType<HexEngineCommand>
> = {
  MOVE_HERO: MoveHeroCommandSchema,
  CROSS_EXIT: CrossExitCommandSchema,
  KNOWLEDGE: KnowledgeCommandSchema,
  SACRIFICE_TO_SKILL: SacrificeToSkillCommandSchema,
  RESET_SKILLS: ResetSkillsCommandSchema,
  MOVE_ITEM: MoveItemCommandSchema,
  AUTO_PLACE_ITEM: AutoPlaceItemCommandSchema,
  STORE_RESOURCES: StoreResourcesCommandSchema,
  SORT_STASH: SortStashCommandSchema,
  UNLOCK_STASH_CHEST: UnlockStashChestCommandSchema,
  GRANT_ITEM: GrantItemCommandSchema,
  CONSUME_ITEM: ConsumeItemCommandSchema,
};
