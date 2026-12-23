import type { HexEngineActionContext } from '../commands/apply-command';
import type { DomainEvent } from '../commands/types';
import { HeroModel } from '../models/hero-model';
import type { THeroToolKey } from '../content/equipment.content';
import type { TGameEventType } from '../abstraction/abstract-action';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';

export type WorldEffect =
  | { kind: 'stopTool' }
  | { kind: 'clearResolvedActions' }
  | { kind: 'log'; source: string; text: string; type?: TGameEventType };

export interface WorldClientHint {
  tool: {
    dragging: boolean;
    hover: IHexCoordinates | null;
    active: THeroToolKey | null;
    itemId?: string;
  };
}

export function createRecordingPorts(): {
  ctx: HexEngineActionContext;
  effects: WorldEffect[];
} {
  const effects: WorldEffect[] = [];
  const ctx: HexEngineActionContext = {
    heroToolStore: {
      clearResolvedActions: () => {
        effects.push({ kind: 'clearResolvedActions' });
      },
      stopTool: () => {
        effects.push({ kind: 'stopTool' });
      },
    },
    hero: { hero: new HeroModel() },
    events: {
      push: (source: string, text: string, type?: TGameEventType) => {
        effects.push({ kind: 'log', source, text, ...(type ? { type } : {}) });
      },
    },
    worldMap: { combatActive: false },
  };
  return { ctx, effects };
}

export function eventsOfType(events: readonly DomainEvent[], type: string): DomainEvent[] {
  return events.filter((event) => event.type === type);
}
