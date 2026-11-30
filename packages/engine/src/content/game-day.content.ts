import { z } from 'zod';

const threshold = z.number().int().positive();
const rulesSchema = z
  .object({
    willSpent: threshold,
  })
  .strict();

export const GAME_DAY_RULES = Object.freeze(rulesSchema.parse({ willSpent: 500 }));
