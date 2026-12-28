import { returnPairSchema } from '../hero-portal/state';
import { z } from 'zod';
import { createKnowledgeState, knowledgeStateSchema } from '../knowledge/state';
import { LOCATION_KEYS } from '../registry/location-key';
import { HERO_BASE_HEALTH } from '../models/hero-model';
import { emptyQuestLog, questLogSchema } from '../quests/quest-log-state';
import { emptyListings, listingsSchema } from '../trade/listing-state';
import { tradersStateSchema } from '../trade/trade-state';
import { uniqueBuybackSchema } from '../trade/unique-buyback';
import { delvesStateSchema } from '../delves/delve-record';
import { effortStateSchema } from '../effort/effort-state';
import { gameDaySchema } from '../game-day/game-day-state';

export const CAMP_FIRST_CHEST_REWARD = 'camp-first-chest';

export const presenceSchema = z
  .object({
    locationKey: z.enum(LOCATION_KEYS),
    mapId: z.string().min(1).max(80),
    coordinates: z.object({
      columnIndex: z.number().int().min(0).max(255),
      rowIndex: z.number().int().min(0).max(255),
    }),
  })
  .strict();
export type Presence = z.infer<typeof presenceSchema>;

export const heroHealthSchema = z
  .object({
    current: z.number().min(0).max(10),
    bonus: z.number().min(0).max(10),
    debt: z.number().min(0).max(10),
  })
  .strict();

export const portalSwitchSchema = z.enum(['ON', 'OFF']);
export type PortalSwitch = z.infer<typeof portalSwitchSchema>;

export const progressStateSchema = z
  .object({
    claimedRewards: z.array(z.string().min(1)).max(1000),
    knowledge: knowledgeStateSchema,
    presence: presenceSchema.nullable(),
    steps: z.number().int().nonnegative(),
    paidSteps: z.number().int().nonnegative(),
    health: heroHealthSchema,
    kills: z.number().int().nonnegative(),
    trips: z.number().int().nonnegative(),
    traders: tradersStateSchema,
    listings: listingsSchema,
    uniqueBuyback: uniqueBuybackSchema,
    quests: questLogSchema,
    day: gameDaySchema.optional(),
    delves: delvesStateSchema.optional(),
    effort: effortStateSchema.optional(),
    graveExitWarningAcknowledged: z.boolean(),
    portals: portalSwitchSchema.optional(),
    teleport: z.boolean().optional(),
    returnPair: returnPairSchema.optional(),
  })
  .strict();
export type ProgressState = z.infer<typeof progressStateSchema>;

export function emptyProgressState(heroId: string): ProgressState {
  return {
    claimedRewards: [],
    knowledge: createKnowledgeState(heroId),
    presence: null,
    steps: 0,
    paidSteps: 0,
    health: { current: HERO_BASE_HEALTH, bonus: 0, debt: 0 },
    kills: 0,
    trips: 0,
    traders: {},
    listings: emptyListings(),
    uniqueBuyback: {},
    quests: emptyQuestLog(),
    graveExitWarningAcknowledged: false,
  };
}
