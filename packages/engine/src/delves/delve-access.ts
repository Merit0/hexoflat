import { z } from 'zod';
import { DELVE_ACCESS_JSON } from '../content/delves/delve-access.content';

export const delveAccessSchema = z.record(
  z.string(),
  z.strictObject({ blocked: z.boolean(), blockedEntrances: z.array(z.string()) }),
);

export type DelveAccess = z.infer<typeof delveAccessSchema>[string];

const access = delveAccessSchema.parse(JSON.parse(DELVE_ACCESS_JSON));

export function isDelveEntranceBlocked(entranceId: string): boolean {
  const location = entranceId.slice(0, entranceId.lastIndexOf('.'));
  if (!Object.hasOwn(access, location)) return false;
  const rule = access[location];
  return rule.blocked || rule.blockedEntrances.includes(entranceId);
}
