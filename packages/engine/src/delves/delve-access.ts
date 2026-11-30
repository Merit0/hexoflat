import { z } from 'zod';
import { DELVE_ACCESS_JSON } from '../content/delves/delve-access.content';

export const delveAccessSchema = z.record(
  z.string(),
  z.strictObject({ blocked: z.boolean(), blockedEntrances: z.array(z.string()) }),
);

export type DelveAccessConfig = z.infer<typeof delveAccessSchema>;
export type DelveAccess = DelveAccessConfig[string];

export function parseDelveAccessSource(source: string): DelveAccessConfig {
  const json = /^export const DELVE_ACCESS_JSON = `([\s\S]*)`;\s*$/.exec(source)?.[1];
  if (json === undefined) throw new Error('Invalid delve access content');
  return delveAccessSchema.parse(JSON.parse(json));
}

const access = delveAccessSchema.parse(JSON.parse(DELVE_ACCESS_JSON));

export function isDelveEntranceBlocked(
  entranceId: string,
  rules: DelveAccessConfig = access,
): boolean {
  const location = entranceId.slice(0, entranceId.lastIndexOf('.'));
  if (!Object.hasOwn(rules, location)) return false;
  const rule = rules[location];
  return rule.blocked || rule.blockedEntrances.includes(entranceId);
}
