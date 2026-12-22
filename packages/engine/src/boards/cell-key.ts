import { z } from 'zod';

export const cellKeySchema = z.string().regex(/^(0|[1-9]\d*):(0|[1-9]\d*)$/);
