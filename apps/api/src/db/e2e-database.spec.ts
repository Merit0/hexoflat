import { describe, expect, it } from 'vitest';
import { e2eDatabaseUrl } from './e2e-database';

const PASSWORD = 'not-for-logs';
const address = (target: string) => `postgresql://tester:${PASSWORD}@${target}`;
const VALID = address('localhost:5433/hexoflat_e2e');

function refusalOf(environment: Record<string, string | undefined>): string {
  try {
    e2eDatabaseUrl(environment);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('The configuration was accepted.');
}

describe('e2eDatabaseUrl', () => {
  it.each([VALID, address('127.0.0.1:5433/hexoflat_e2e')])(
    'REQ-QA-001 accepts the dedicated local database: target %#',
    (url) => {
      expect(e2eDatabaseUrl({ E2E_DATABASE_URL: url })).toBe(url);
    },
  );

  it.each([
    'hexoflat',
    'hexoflat_test',
    'postgres',
    'template0',
    'template1',
    'hexoflat_e2e_copy',
    'my_hexoflat_e2e',
    'HEXOFLAT_E2E',
    'hexoflat/hexoflat_e2e',
    'hexoflat_e2e/',
    '',
  ])('REQ-QA-002 refuses the database "%s"', (database) => {
    expect(refusalOf({ E2E_DATABASE_URL: address(`localhost:5433/${database}`) })).toMatch(
      /the database must be hexoflat_e2e/,
    );
  });

  it.each([undefined, ''])('REQ-QA-003 refuses a missing value: %s', (value) => {
    const development = address('localhost:5433/hexoflat');

    expect(refusalOf({ E2E_DATABASE_URL: value, DATABASE_URL: development })).toMatch(/is not set/);
  });

  it.each(['hexoflat_e2e', 'postgresql://', 'mysql://tester@localhost:5433/hexoflat_e2e'])(
    'REQ-QA-003 refuses the malformed value "%s"',
    (value) => {
      expect(() => e2eDatabaseUrl({ E2E_DATABASE_URL: value })).toThrow(/E2E database refused/);
    },
  );

  it.each(['db.example.com:5432', '10.0.0.5:5432', 'localhost.example.com:5432', '0.0.0.0:5433'])(
    'REQ-QA-003 refuses the remote host "%s"',
    (host) => {
      expect(refusalOf({ E2E_DATABASE_URL: address(`${host}/hexoflat_e2e`) })).toMatch(
        /the host must be one of/,
      );
    },
  );

  it.each([
    '?host=db.example.com',
    '?port=5432',
    '?options=-c%20search_path%3Dother',
    '?dbname=hexoflat',
    '#hexoflat',
  ])('REQ-QA-004 refuses the parameter "%s"', (parameter) => {
    expect(refusalOf({ E2E_DATABASE_URL: VALID + parameter })).toMatch(/has parameters/);
  });

  it.each([
    'postgresql://localhost:5433/hexoflat_e2e',
    'postgresql://tester@localhost/hexoflat_e2e',
  ])(
    'REQ-QA-004 refuses an address that leaves the user or the port to PG* variables: %s',
    (value) => {
      expect(refusalOf({ E2E_DATABASE_URL: value })).toMatch(/must name the user and the port/);
    },
  );

  it.each(['DATABASE_URL', 'TEST_DATABASE_URL'])(
    'REQ-QA-004 refuses a database that %s also names',
    (name) => {
      expect(refusalOf({ E2E_DATABASE_URL: VALID, [name]: VALID })).toMatch(
        new RegExp(`${name} also names hexoflat_e2e`),
      );
    },
  );

  it('REQ-QA-004 ignores a DATABASE_URL that names the development database', () => {
    const development = address('localhost:5433/hexoflat');

    expect(e2eDatabaseUrl({ E2E_DATABASE_URL: VALID, DATABASE_URL: development })).toBe(VALID);
  });

  it.each(['localhost:5433/hexoflat', 'db.example.com:5432/hexoflat_e2e', 'local host/x'])(
    'REQ-QA-022 a refusal does not show the password: %s',
    (target) => {
      expect(refusalOf({ E2E_DATABASE_URL: address(target) })).not.toContain(PASSWORD);
    },
  );
});
