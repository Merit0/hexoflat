import { describe, expect, it } from 'vitest';
import { emptyInventoryState } from '../inventory/inventory-state';
import { executePlayerCommand } from './execute-player-command';
import { PLAYER_COMMAND_SCHEMAS } from './player-commands';
import { emptyProgressState } from './progress-state';

const HERO = 'hero-1';

function send(teleport: boolean, progress = emptyProgressState(HERO)) {
  return executePlayerCommand(
    { inventory: emptyInventoryState(HERO), progress },
    { type: 'SWITCH_TELEPORT', payload: { heroId: HERO, teleport } },
    { devGrantAllowed: false, inventory: { stashOpen: false, battleOpen: false } },
  );
}

describe('REQ-RETURN-031 the player switches the teleport', () => {
  it('REQ-RETURN-031 ON is saved in the progress and told by one event', () => {
    const progress = emptyProgressState(HERO);

    expect(send(true, progress)).toEqual({
      ok: true,
      changed: { progress: { ...progress, teleport: true } },
      events: [{ type: 'TELEPORT_SWITCHED', payload: { heroId: HERO, teleport: true } }],
    });
  });

  it('REQ-RETURN-031 OFF on a progress without the field changes nothing', () => {
    expect(send(false)).toEqual({ ok: true, changed: {}, events: [] });
  });

  it('REQ-RETURN-031 a value other than a boolean is refused', () => {
    const command = { type: 'SWITCH_TELEPORT', payload: { heroId: HERO, teleport: 'ON' } };

    expect(PLAYER_COMMAND_SCHEMAS.SWITCH_TELEPORT.safeParse(command).success).toBe(false);
  });
});
