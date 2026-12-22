import { vi } from 'vitest';
import type HexMapModel from '../map/models/hex-map-model';
import type { HeroState } from '../hero-movement/hero-state';
import type { HexEngineActionContext, HexEngineState } from './apply-command';

export function toState(map: HexMapModel, heroes: Record<string, HeroState> = {}): HexEngineState {
  return { map, heroes };
}

export function buildHero(overrides: Partial<HeroState> = {}): HeroState {
  return {
    id: 'hero-1',
    controlledBy: null,
    coordinates: { columnIndex: 0, rowIndex: 0 },
    heroSteps: 0,
    portal: null,
    ...overrides,
  };
}

export function createContext(
  overrides: Partial<HexEngineActionContext> = {},
): HexEngineActionContext {
  return {
    heroToolStore: { clearResolvedActions: vi.fn(), stopTool: vi.fn() },
    hero: { hero: { name: 'Hero' } },
    events: { push: vi.fn() },
    worldMap: { combatActive: false },
    ...overrides,
  };
}
