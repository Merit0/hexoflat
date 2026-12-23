import { z } from 'zod';

export const boardIdSchema = z.string().min(1).brand<'BoardId'>();
export type BoardId = z.infer<typeof boardIdSchema>;
