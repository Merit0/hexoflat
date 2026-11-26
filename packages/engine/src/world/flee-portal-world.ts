import { creatureById } from '../battle/battle-board';
import type { DomainEvent } from '../commands/types';
import { delveCooldownEnd, openDelveAt } from '../delves/delve-record';
import { gameDayAt } from '../game-day/game-day';
import { payForReturnScroll } from '../portal/apply-portal';
import { heroSummaries, spendBattleConsumables } from '../squads/squad-battle';
import { leaveBattleForCamp } from './respawn-world';
import type { TravelOutcome, TravelRun } from './travel-types';

export interface FleeQuote {
  battleId: string;
  closedUntilDay: number;
}

function refuse(code: string, events: DomainEvent[] = []): TravelOutcome {
  return { ok: false, code, events, effects: [] };
}

export function fleePortalWorld(run: TravelRun, quote: FleeQuote): TravelOutcome {
  const { world, heroId } = run;
  const { battle, engagement } = world;
  const delve = openDelveAt(run.progress.delves, world.mapId);
  if (!delve) return refuse('NOT_IN_DELVE');
  if (!battle || battle.id !== quote.battleId || battle.phase === 'ended') {
    return refuse('BATTLE_CHANGED');
  }
  const hero = creatureById(battle, heroId);
  if (!hero || hero.hp <= 0) return refuse('BATTLE_CHANGED');
  const { day } = gameDayAt(run.progress.day, run.now);
  if (quote.closedUntilDay !== delveCooldownEnd(delve, day.id)) return refuse('FLEE_DAY_CHANGED');

  const progress = structuredClone(run.progress);
  const inventory = { current: run.inventory, events: [] as DomainEvent[] };
  const paid = payForReturnScroll(heroId, progress.knowledge, inventory, 'portal:flee');
  if (!paid.ok) return refuse(paid.reason, paid.events);
  const heroes = engagement ? heroSummaries(battle, engagement) : [];
  spendBattleConsumables(inventory, heroes);

  const arrival = leaveBattleForCamp({ ...run, progress, inventory: inventory.current }, 'FLEE');
  if (!arrival.ok) return arrival;
  return {
    ...arrival,
    events: [
      ...inventory.events,
      ...paid.events,
      {
        type: 'BATTLE_CLOSED',
        payload: { heroId, battleId: battle.id, outcome: 'flee', heroes, kills: 0 },
      },
      ...arrival.events,
    ],
  };
}
