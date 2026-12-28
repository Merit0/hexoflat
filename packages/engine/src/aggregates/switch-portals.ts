import type { DomainEvent } from '../commands/types';
import type { DrawnTokenChoice } from '../world/token-layout';
import type { PortalSwitch, ProgressState } from './progress-state';

function portalsOf(progress: ProgressState): PortalSwitch {
  return progress.portals ?? 'ON';
}

export function drawnTokenChoiceOf(progress: ProgressState): DrawnTokenChoice {
  return portalsOf(progress) === 'ON' ? 'DRAWN' : 'REPLACEMENT';
}

export function switchPortals(
  progress: ProgressState,
  portals: PortalSwitch,
): {
  changed: { progress?: ProgressState };
  events: DomainEvent[];
} {
  if (portalsOf(progress) === portals) return { changed: {}, events: [] };
  return {
    changed: { progress: { ...progress, portals } },
    events: [{ type: 'PORTALS_SWITCHED', payload: { heroId: progress.knowledge.heroId, portals } }],
  };
}
