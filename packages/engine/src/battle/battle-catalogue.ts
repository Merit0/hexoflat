import { dimensionSchema, EDimension, locationDimensionSchema } from '../dimensions/dimensions';
import { sharedWithSchema } from '../dimensions/availability';
import { z } from 'zod';
import { usePriceOf } from '../content/content-accessors';
import { contentKey } from '../content/content-keys';
import {
  SKELETON_ARCHER_TABLE_ID,
  SKELETON_KING_TABLE_ID,
  SKELETON_WARRIOR_TABLE_ID,
} from '../content/loot-tables.content';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import type { BattleCreatureView, BattleItem } from './battle-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { newParticipant, type ParticipantTraits } from './participants';

const i18nKey = z.string().regex(/^content\.battle\.[a-z0-9-]+\.[a-zA-Z]+$/);

export const battleItemDefSchema = z
  .object({
    id: z.string().min(1),
    dimension: dimensionSchema,
    sharedWith: sharedWithSchema.optional(),
    power: z.number().int().positive().optional(),
    range: z.object({ min: z.number().int().min(2), max: z.number().int().min(2) }).optional(),
    block: z.object({ sides: z.number().int().positive() }).optional(),
    heal: z.number().int().positive().optional(),
    usePrice: z.number().int().positive().optional(),
    title: i18nKey,
    tableRule: i18nKey,
  })
  .refine((def) => def.heal === undefined || def.usePrice !== undefined, {
    message: 'a usable item needs a usePrice',
    path: ['usePrice'],
  });
export type BattleItemDef = z.infer<typeof battleItemDefSchema>;

export const BATTLE_BEHAVIOURS = ['hero', 'warrior', 'king', 'archer'] as const;
export type BattleBehaviour = (typeof BATTLE_BEHAVIOURS)[number];

export const battleCreatureDefSchema = z.object({
  id: z.string().min(1),
  dimension: locationDimensionSchema,
  behaviour: z.enum(BATTLE_BEHAVIOURS),
  token: z.string().min(1),
  hp: z.number().int().positive(),
  weight: z.number().int().min(0),
  force: z.number().int().min(0),
  visionRange: z.number().int().nonnegative().optional(),
  hands: z.object({ right: z.string().nullable(), left: z.string().nullable() }),
  lootTableId: z.string().min(1).optional(),
  title: i18nKey,
  tableRule: i18nKey,
});
export type BattleCreatureDef = z.infer<typeof battleCreatureDefSchema>;

export const battleObjectDefSchema = z.object({
  id: z.string().min(1),
  dimension: dimensionSchema,
  title: i18nKey,
  tableRule: i18nKey,
});
export type BattleObjectDef = z.infer<typeof battleObjectDefSchema>;

function requiredUsePrice(key: THexobjectKey): number {
  const price = usePriceOf(key);
  if (price === null) throw new Error(`Usable item ${key} has no usePrice`);
  return price;
}

function texts(id: string) {
  return { title: `content.battle.${id}.title`, tableRule: `content.battle.${id}.tableRule` };
}

function byId<T extends { id: string }>(schema: z.ZodType<T>, defs: T[]): Record<string, T> {
  return Object.fromEntries(defs.map((def) => [def.id, schema.parse(def)]));
}

export const BATTLE_ITEMS: Record<string, BattleItemDef> = byId(battleItemDefSchema, [
  { id: 'sword', dimension: EDimension.EARTH, power: 2, ...texts('sword') },
  { id: 'dagger', dimension: EDimension.EARTH, power: 1, ...texts('dagger') },
  { id: 'wooden-shield', dimension: EDimension.EARTH, ...texts('wooden-shield') },
  {
    id: 'health-potion',
    dimension: EDimension.EARTH,
    sharedWith: 'all',
    heal: 2,
    usePrice: requiredUsePrice(HEXOBJECT_KEYS.HEALTH_BOTTLE),
    ...texts('health-potion'),
  },
  { id: 'bone-blade', dimension: EDimension.UNDERWORLD, power: 2, ...texts('bone-blade') },
  {
    id: 'bone-buckler',
    dimension: EDimension.UNDERWORLD,
    block: { sides: 1 },
    ...texts('bone-buckler'),
  },
  { id: 'king-cleaver', dimension: EDimension.UNDERWORLD, power: 1, ...texts('king-cleaver') },
  {
    id: 'king-shield',
    dimension: EDimension.UNDERWORLD,
    block: { sides: 2 },
    ...texts('king-shield'),
  },
  {
    id: 'bone-bow',
    dimension: EDimension.UNDERWORLD,
    power: 1,
    range: { min: 2, max: 3 },
    ...texts('bone-bow'),
  },
]);

export const BATTLE_CREATURES: Record<string, BattleCreatureDef> = byId(battleCreatureDefSchema, [
  {
    id: 'hero',
    dimension: EDimension.EARTH,
    behaviour: 'hero',
    token: HEXOBJECT_KEYS.HERO,
    hp: 6,
    weight: 1,
    force: 1,
    hands: { right: 'sword', left: 'wooden-shield' },
    ...texts('hero'),
  },
  {
    id: 'skeleton-warrior',
    dimension: EDimension.UNDERWORLD,
    behaviour: 'warrior',
    token: 'skeleton-warrior',
    hp: 5,
    weight: 1,
    force: 1,
    visionRange: 2,
    hands: { right: 'bone-blade', left: 'bone-buckler' },
    lootTableId: SKELETON_WARRIOR_TABLE_ID,
    ...texts('skeleton-warrior'),
  },
  {
    id: 'skeleton-king',
    dimension: EDimension.UNDERWORLD,
    behaviour: 'king',
    token: 'skeleton-king',
    hp: 13,
    weight: 3,
    force: 2,
    visionRange: 2,
    hands: { right: 'king-cleaver', left: 'king-shield' },
    lootTableId: SKELETON_KING_TABLE_ID,
    ...texts('skeleton-king'),
  },
  {
    id: 'skeleton-archer',
    dimension: EDimension.UNDERWORLD,
    behaviour: 'archer',
    token: 'skeleton-archer',
    hp: 2,
    weight: 1,
    force: 1,
    visionRange: 2,
    hands: { right: 'bone-bow', left: null },
    lootTableId: SKELETON_ARCHER_TABLE_ID,
    ...texts('skeleton-archer'),
  },
]);

export const BATTLE_OBJECTS: Record<string, BattleObjectDef> = byId(
  battleObjectDefSchema,
  ['wall', 'rubble', 'ledge', 'oil', 'saw', 'boulder'].map((id) => ({
    id,
    dimension: EDimension.UNDERWORLD,
    ...texts(id),
  })),
);

const BATTLE_KIND_BY_HEXOBJECT: Record<string, string> = {
  [HEXOBJECT_KEYS.SKELETOR]: 'skeleton-warrior',
};

const BATTLE_ITEM_BY_HEXOBJECT: Record<string, string> = {
  [HEXOBJECT_KEYS.SWORD]: 'sword',
  [HEXOBJECT_KEYS.SHIELD]: 'wooden-shield',
  [HEXOBJECT_KEYS.HEALTH_BOTTLE]: 'health-potion',
};

export function battleKindOfHexobject(hexobjectKey: string): string | null {
  return BATTLE_KIND_BY_HEXOBJECT[hexobjectKey] ?? null;
}

export function battleItemOfHexobject(hexobjectKey: string): string | null {
  return BATTLE_ITEM_BY_HEXOBJECT[hexobjectKey] ?? null;
}

export function hexobjectOfBattleItem(itemKey: string): THexobjectKey | null {
  const keys = Object.keys(BATTLE_ITEM_BY_HEXOBJECT) as THexobjectKey[];
  return keys.find((key) => BATTLE_ITEM_BY_HEXOBJECT[key] === itemKey) ?? null;
}

export function battleItem(id: string): BattleItem {
  const def = BATTLE_ITEMS[id];
  if (!def) throw new Error(`Unknown battle item: ${id}`);
  const item: BattleItem = { key: id };
  if (def.power) item.power = def.power;
  if (def.range) item.range = { ...def.range };
  if (def.heal) item.heal = def.heal;
  if (def.usePrice) item.usePrice = def.usePrice;
  return item;
}

export function battleTokenKeyOfKind(kind: string): THexobjectKey {
  const def = BATTLE_CREATURES[kind];
  if (!def) throw new Error(`Unknown battle creature kind: ${kind}`);
  return contentKey(def.token);
}

export function behaviourOf(kind: string): BattleBehaviour {
  return BATTLE_CREATURES[kind]?.behaviour ?? 'warrior';
}

export function enemyCreature(kind: string, id: string, pos: IHexCoordinates): BattleCreatureView {
  const def = BATTLE_CREATURES[kind];
  if (!def || def.behaviour === 'hero') throw new Error(`Unknown enemy kind: ${kind}`);
  const traits: ParticipantTraits = {
    id,
    side: 'enemies',
    kind,
    weight: def.weight,
    force: def.force,
    hands: {
      right: def.hands.right ? battleItem(def.hands.right) : null,
      left: def.hands.left ? battleItem(def.hands.left) : null,
    },
    bag: [],
  };
  return newParticipant(traits, pos, def.hp, def.hp);
}

export function lootTableIdOfKind(kind: string): string | undefined {
  return BATTLE_CREATURES[kind]?.lootTableId;
}
