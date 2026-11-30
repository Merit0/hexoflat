import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { readDevDelveAccess } from './dev-delve-access';

vi.mock('node:fs', { spy: true });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('loads the current draft on each read while dev fixtures are enabled', () => {
  vi.mocked(readFileSync).mockClear();
  vi.stubEnv('HEXOFLAT_E2E_FIXTURES', '1');
  vi.stubEnv('NODE_ENV', 'development');
  const blocked = { silesia: { blocked: false, blockedEntrances: ['silesia.10-3'] } };
  vi.mocked(readFileSync)
    .mockReturnValueOnce('export const DELVE_ACCESS_JSON = `' + JSON.stringify(blocked) + '`;')
    .mockReturnValueOnce('export const DELVE_ACCESS_JSON = `{}`;');

  expect(readDevDelveAccess()).toEqual(blocked);
  expect(readDevDelveAccess()).toEqual({});
  vi.stubEnv('NODE_ENV', 'production');
  expect(readDevDelveAccess()).toBeUndefined();
  expect(readFileSync).toHaveBeenCalledTimes(2);
});
