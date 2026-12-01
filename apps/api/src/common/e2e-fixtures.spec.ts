import { afterEach, describe, expect, it } from 'vitest';
import {
  assertE2eFixturesSafe,
  boardView,
  devWholeBoardEnabled,
  e2eFixturesEnabled,
} from './e2e-fixtures';

const saved = {
  flag: process.env.HEXOFLAT_E2E_FIXTURES,
  wholeBoard: process.env.HEXOFLAT_DEV_WHOLE_BOARD,
  env: process.env.NODE_ENV,
};

function setFlag(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function set(flag: string | undefined, env: string, wholeBoard?: string) {
  setFlag('HEXOFLAT_E2E_FIXTURES', flag);
  setFlag('HEXOFLAT_DEV_WHOLE_BOARD', wholeBoard);
  process.env.NODE_ENV = env;
}

describe('the e2e fixtures flag', () => {
  afterEach(() => {
    set(saved.flag, saved.env ?? 'test', saved.wholeBoard);
  });

  it('is on only with the flag set to 1 outside production', () => {
    set('1', 'development');
    expect(e2eFixturesEnabled()).toBe(true);
    set(undefined, 'development');
    expect(e2eFixturesEnabled()).toBe(false);
    set('true', 'development');
    expect(e2eFixturesEnabled()).toBe(false);
    set('1', 'production');
    expect(e2eFixturesEnabled()).toBe(false);
  });

  it('refuses to start when the flag is on in production, and only then', () => {
    set('1', 'production');
    expect(() => assertE2eFixturesSafe()).toThrow(/production/);
    set('1', 'development');
    expect(() => assertE2eFixturesSafe()).not.toThrow();
    set(undefined, 'production');
    expect(() => assertE2eFixturesSafe()).not.toThrow();
  });
});

describe('the dev whole-board flag', () => {
  afterEach(() => {
    set(saved.flag, saved.env ?? 'test', saved.wholeBoard);
  });

  it('shows the whole board only with both dev flags set to 1 outside production', () => {
    set('1', 'development', '1');
    expect(devWholeBoardEnabled()).toBe(true);
    expect(boardView()).toBe('DEV_WHOLE_BOARD');
    set(undefined, 'development', '1');
    expect(devWholeBoardEnabled()).toBe(false);
    set('1', 'development');
    expect(devWholeBoardEnabled()).toBe(false);
    set('1', 'development', 'true');
    expect(devWholeBoardEnabled()).toBe(false);
    expect(boardView()).toBe('PLAYER');
  });

  it('is refused in production config: never on, and the API refuses to start', () => {
    set('1', 'production', '1');
    expect(devWholeBoardEnabled()).toBe(false);
    expect(boardView()).toBe('PLAYER');
    expect(() => assertE2eFixturesSafe()).toThrow(/production/);
    set(undefined, 'production', '1');
    expect(() => assertE2eFixturesSafe()).toThrow(/HEXOFLAT_DEV_WHOLE_BOARD=1 .*production/);
    set(undefined, 'production');
    expect(() => assertE2eFixturesSafe()).not.toThrow();
  });
});
