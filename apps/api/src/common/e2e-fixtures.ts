import type { BoardView } from '@hexoflat/engine/world/client-projection';

const DEV_ONLY_FLAGS = ['HEXOFLAT_E2E_FIXTURES', 'HEXOFLAT_DEV_WHOLE_BOARD'] as const;

export function e2eFixturesEnabled(): boolean {
  return process.env.HEXOFLAT_E2E_FIXTURES === '1' && process.env.NODE_ENV !== 'production';
}

export function devWholeBoardEnabled(): boolean {
  return process.env.HEXOFLAT_DEV_WHOLE_BOARD === '1' && e2eFixturesEnabled();
}

export function boardView(): BoardView {
  return devWholeBoardEnabled() ? 'DEV_WHOLE_BOARD' : 'PLAYER';
}

export function assertE2eFixturesSafe(): void {
  if (process.env.NODE_ENV !== 'production') return;
  for (const flag of DEV_ONLY_FLAGS) {
    if (process.env[flag] === '1')
      throw new Error(
        `${flag}=1 is not allowed in production (refusing to start with dev-only flags on).`,
      );
  }
}
