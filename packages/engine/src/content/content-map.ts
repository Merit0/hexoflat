import { deepFreeze } from '../utils/freeze/deep-freeze';
import type { TCodeHexobjectKey, THexobjectKey } from '../registry/hexobjects-registry';
import type { TContentDefinition, TContentEntry } from './content-schema';
import { RESOURCE_CONTENT } from './resources.content';
import { LOOT_CONTENT } from './loot.content';
import { HARVESTED_ITEM_CONTENT } from './harvested-items.content';
import { CREATURE_CONTENT } from './creatures.content';
import { TOOL_CONTENT } from './tools.content';
import { CONSTRUCTION_CONTENT } from './constructions.content';
import { EQUIPMENT_CONTENT } from './equipment.content';

const CONTENT_ENTRIES = {
  ...RESOURCE_CONTENT,
  ...LOOT_CONTENT,
  ...HARVESTED_ITEM_CONTENT,
  ...CREATURE_CONTENT,
  ...TOOL_CONTENT,
  ...CONSTRUCTION_CONTENT,
  ...EQUIPMENT_CONTENT,
} satisfies Record<TCodeHexobjectKey, TContentEntry>;

export type TContentCatalogue = Readonly<Record<THexobjectKey, TContentDefinition>>;

export const CONTENT: TContentCatalogue = deepFreeze(
  CONTENT_ENTRIES as Record<string, TContentEntry> as TContentCatalogue,
);
