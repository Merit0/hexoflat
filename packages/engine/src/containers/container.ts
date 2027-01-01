import { z } from 'zod';
import type { LootDrop } from '../loot';
import { tokenEntryIssue } from '../tokens/token-entry';
import { itemTokenSchema } from '../tokens/token-schema';
import type { Axial } from '../utils/hex-utils';

export type LootLists = LootDrop[][];

export type ContainerKind = 'chest' | 'grave' | 'quest-chest';
export type ContainerStatus = 'full' | 'empty';

export interface ContainerState {
  readonly id: string;
  readonly kind: ContainerKind;
  readonly at: Axial;
  readonly contents: LootLists | null;
  readonly status: ContainerStatus;
  readonly delveKey?: true;
}

export type ContainerRefusal =
  'STANDING_ON_TARGET' | 'CONTAINER_EMPTY' | 'NOT_ADJACENT' | 'NO_ROOM_FOR_LOOT' | 'BAG_FULL';

export type AccessRefusal = Extract<
  ContainerRefusal,
  'STANDING_ON_TARGET' | 'CONTAINER_EMPTY' | 'NOT_ADJACENT'
>;

const lootDropSchema = z
  .strictObject({
    itemKey: z.custom<LootDrop['itemKey']>((key) => typeof key === 'string' && key.length > 0),
    amount: z.number().int().min(1),
    guaranteed: z.boolean(),
    token: itemTokenSchema.optional(),
    baseKey: z.string().optional(),
  })
  .refine((drop) => !drop.token || tokenEntryIssue(drop, drop.itemKey) === null);

export const containerStateSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.enum(['chest', 'grave', 'quest-chest']),
  at: z.strictObject({ q: z.number().int(), r: z.number().int() }),
  contents: z.array(z.array(lootDropSchema)).nullable(),
  status: z.enum(['full', 'empty']),
  delveKey: z.literal(true).optional(),
});

export function emptiedContainer({ id, kind, at }: ContainerState): ContainerState {
  return { id, kind, at, contents: [], status: 'empty' };
}
