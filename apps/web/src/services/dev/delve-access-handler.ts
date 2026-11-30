import { z } from 'zod';
import { drawnDelveEntrances } from '@hexoflat/engine/content/boards/delve-entrance-spots';
import { delveAccessSchema, type DelveAccess } from '@hexoflat/engine/delves/delve-access';
import { delveEntranceId } from '@hexoflat/engine/delves/delve-record';

const requestSchema = z.strictObject({
  locationKey: z.string(),
  change: z.strictObject({ entranceId: z.string().optional(), blocked: z.boolean() }).optional(),
});

const sourcePattern = /^export const DELVE_ACCESS_JSON = `([\s\S]*)`;\s*$/;
interface DelveAccessResponse {
  status: number;
  body: DelveAccess | null;
  fileName?: string;
  fileContent?: string;
}

const badRequest = { status: 400, body: null };

export function handleDelveAccessRequest(body: string, source = ''): DelveAccessResponse {
  try {
    const request = requestSchema.safeParse(JSON.parse(body));
    const json = sourcePattern.exec(source)?.[1];
    if (!request.success || json === undefined) return badRequest;
    const { locationKey, change } = request.data;
    const entrances = drawnDelveEntrances(locationKey);
    if (entrances.length === 0) return badRequest;
    const ids = entrances.map(({ hex }) => delveEntranceId(locationKey, hex));
    const access = delveAccessSchema.parse(JSON.parse(json));
    const current: DelveAccess = access[locationKey] ?? { blocked: false, blockedEntrances: [] };
    if (!change) return { status: 200, body: current };

    const { entranceId, blocked } = change;
    if (entranceId === undefined) {
      current.blocked = blocked;
    } else {
      if (!ids.includes(entranceId)) return badRequest;
      const blockedEntrances = new Set(current.blockedEntrances);
      if (blocked) blockedEntrances.add(entranceId);
      else blockedEntrances.delete(entranceId);
      current.blockedEntrances = [...blockedEntrances].sort();
    }
    if (current.blocked || current.blockedEntrances.length) access[locationKey] = current;
    else delete access[locationKey];
    return {
      status: 200,
      body: current,
      fileName: 'delve-access.content.ts',
      fileContent: 'export const DELVE_ACCESS_JSON = `' + JSON.stringify(access, null, 2) + '`;\n',
    };
  } catch {
    return badRequest;
  }
}
