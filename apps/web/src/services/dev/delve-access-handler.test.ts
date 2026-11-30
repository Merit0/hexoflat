import { expect, it } from 'vitest';
import { drawnDelveEntrances } from '@hexoflat/engine/content/boards/delve-entrance-spots';
import { delveEntranceId } from '@hexoflat/engine/delves/delve-record';
import { handleDelveAccessRequest } from './delve-access-handler';

const source = 'export const DELVE_ACCESS_JSON = `{}`;\n';
const locationKey = 'silesia';
const id = delveEntranceId(locationKey, drawnDelveEntrances(locationKey)[0].hex);

function send(
  locationKey: string,
  current: string,
  change?: { entranceId?: string; blocked: boolean },
) {
  return handleDelveAccessRequest(JSON.stringify({ locationKey, change }), current);
}

it('keeps a map block independent of its individual entrances', () => {
  expect(send(locationKey, source)).toEqual({
    status: 200,
    body: { blocked: false, blockedEntrances: [] },
  });
  const entrance = send(locationKey, source, { entranceId: id, blocked: true });
  const map = send(locationKey, entrance.fileContent!, { blocked: true });
  expect(map.body).toEqual({ blocked: true, blockedEntrances: [id] });
  const unblocked = send(locationKey, map.fileContent!, { blocked: false });
  expect(unblocked.body).toEqual({ blocked: false, blockedEntrances: [id] });
  expect(send('silesia-north', unblocked.fileContent!).body).toEqual({
    blocked: false,
    blockedEntrances: [],
  });
  const clear = send(locationKey, unblocked.fileContent!, { entranceId: id, blocked: false });
  expect(clear.fileContent).toBe(source);
});

it('refuses to change entrances outside the selected map or overwrite malformed content', () => {
  expect(send('silesia-north', source, { entranceId: id, blocked: true })).toEqual({
    status: 400,
    body: null,
  });
  expect(send(locationKey, '', { blocked: true })).toEqual({ status: 400, body: null });
});
