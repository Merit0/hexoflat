import { describe, expect, it } from 'vitest';
import { emptyInventoryState } from '../inventory/inventory-state';
import { executePlayerCommand, type PlayerCommandContext } from './execute-player-command';
import { PLAYER_COMMAND_SCHEMAS } from './player-commands';
import { emptyProgressState, progressStateSchema, type PortalSwitch } from './progress-state';
import { drawnTokenChoiceOf } from './switch-portals';

const HERO = 'hero-1';
const CTX: PlayerCommandContext = {
  devGrantAllowed: false,
  inventory: { stashOpen: false, battleOpen: false },
};

function send(portals: PortalSwitch, progress = emptyProgressState(HERO)) {
  const aggregates = { inventory: emptyInventoryState(HERO), progress };
  const payload = { heroId: HERO, portals };
  return executePlayerCommand(aggregates, { type: 'SWITCH_PORTALS', payload }, CTX);
}

describe('REQ-GATE-045 the player switches the portals', () => {
  it('REQ-GATE-045 OFF is saved in the progress and told by one event', () => {
    const progress = emptyProgressState(HERO);

    expect(send('OFF', progress)).toEqual({
      ok: true,
      changed: { progress: { ...progress, portals: 'OFF' } },
      events: [{ type: 'PORTALS_SWITCHED', payload: { heroId: HERO, portals: 'OFF' } }],
    });
  });

  it('REQ-GATE-045 ON on a progress without the field changes nothing', () => {
    expect(send('ON')).toEqual({ ok: true, changed: {}, events: [] });
  });

  it('REQ-GATE-045 a value other than ON or OFF is refused', () => {
    const command = { type: 'SWITCH_PORTALS', payload: { heroId: HERO, portals: true } };

    expect(PLAYER_COMMAND_SCHEMAS.SWITCH_PORTALS.safeParse(command).success).toBe(false);
  });

  it.each([
    { portals: undefined, choice: 'DRAWN' },
    { portals: 'ON', choice: 'DRAWN' },
    { portals: 'OFF', choice: 'REPLACEMENT' },
  ])('REQ-GATE-045 portals $portals lay the $choice tokens', ({ portals, choice }) => {
    const progress = progressStateSchema.parse({ ...emptyProgressState(HERO), portals });

    expect(drawnTokenChoiceOf(progress)).toBe(choice);
  });
});
