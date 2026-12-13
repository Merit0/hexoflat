import { z } from 'zod';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import { asSquad } from './squad-state';

export const squadInstanceSchema = z.object({
  scouted: z.boolean().optional(),
  attempts: z.number().int().min(0).optional(),
  guards: z.string().min(1).optional(),
});
export type SquadInstance = z.infer<typeof squadInstanceSchema>;

export function squadInstanceOf(saved: unknown): SquadInstance {
  const parsed = squadInstanceSchema.safeParse(saved);
  if (!parsed.success) return {};
  return Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== undefined));
}

export function withSquadInstance(obj: THexobject, instance: SquadInstance): THexobject {
  const squad = asSquad(obj);
  if (squad) Object.assign(squad.creature, instance);
  return obj;
}
