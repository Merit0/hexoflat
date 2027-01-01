import type { DomainEvent } from '../commands/types';
import type { TGameEventType } from '../abstraction/abstract-action';

export type WorldEffect = { kind: 'log'; source: string; text: string; type?: TGameEventType };

export function eventsOfType(events: readonly DomainEvent[], type: string): DomainEvent[] {
  return events.filter((event) => event.type === type);
}
