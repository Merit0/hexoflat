import { expect, it, vi } from 'vitest';
import { openDelve, delveEntranceId } from './delve-record';
import { isDelveEntranceBlocked } from './delve-access';
import { projectDelves } from './delve-projection';
import { LEAVE, PROFILE, SECRET, move } from './delve-test-setup';
import { HERO, NORTH, entrance, game } from '../world/delve-world-test-setup';
import { travelWorld } from '../world/travel';

vi.mock('../content/delves/delve-access.content', () => ({
  DELVE_ACCESS_JSON: JSON.stringify({
    silesia: { blocked: true, blockedEntrances: [] },
    'silesia-north': { blocked: false, blockedEntrances: ['silesia-north.8-6'] },
  }),
}));

it.skip('REQ-DELVE-004 blocks ENTER before spending Will or opening a level', () => {
  const { run } = game();
  const { coordinates, id } = entrance(run.world, NORTH);
  const will = run.progress.knowledge.current;
  const result = travelWorld(run, { kind: 'gate', coordinates });

  expect(result).toEqual({
    ok: false,
    code: 'DELVE_DISABLED',
    effects: [],
    events: [
      {
        type: 'DELVE_REJECTED',
        payload: { heroId: HERO, entranceId: id, reason: 'DELVE_DISABLED' },
      },
    ],
  });
  expect(run.progress.knowledge.current).toBe(will);
  expect(run.progress.delves).toBeUndefined();
});

it('REQ-DELVE-004 projects blocked entrances and allows an existing delve to be left', () => {
  const id = delveEntranceId('silesia', { columnIndex: 10, rowIndex: 3 });
  const { delves } = openDelve(
    { opened: {}, records: {} },
    {
      profile: PROFILE,
      heroId: HERO,
      entranceId: id,
      secret: SECRET,
    },
  );
  expect(projectDelves(delves, 1)[id]).toMatchObject({ blocked: true, status: 'OPEN' });
  expect(move(delves, LEAVE).delves.records).toEqual({});
  expect(isDelveEntranceBlocked('silesia-north.8-6')).toBe(true);
  expect(isDelveEntranceBlocked('silesia-north.8-7')).toBe(false);
});

it.skip('REQ-DELVE-004 opens an entrance once the draft removes its built block', () => {
  const { run } = game();
  const { coordinates } = entrance(run.world, NORTH);
  const id = 'silesia.10-3';

  expect(projectDelves(undefined, 1)[id]?.blocked).toBe(true);
  expect(projectDelves(undefined, 1, undefined, {})[id]?.blocked).toBeUndefined();
  expect(travelWorld({ ...run, delveAccess: {} }, { kind: 'gate', coordinates })).toMatchObject({
    ok: true,
    destination: { locationKey: 'cave' },
  });
});
