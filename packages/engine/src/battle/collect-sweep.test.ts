import { describe, expect, it } from 'vitest';
import { emptyInventoryState } from '../inventory/inventory-state';
import { applyBattleCommand } from './apply-battle';
import { isFreeHex, isPassableHex } from './battle-board';
import { BATTLE_RULES } from './battle-content';
import type { BattleState } from './battle-state';
import { playOutSquad } from './collect-playout-test-setup';
import { graveAt } from './collect';
import { hexNeighbours } from './hex-battle-geom';
import { coordinateKey } from '../utils/hex-utils';
import { participantsOf, hpOf, moveParticipant, positionOf } from './participants';

const ON = { ...BATTLE_RULES, graveLootEnabled: true };
const SEEDS = 500;
const SQUAD = ['skeleton-king', 'skeleton-warrior', 'skeleton-warrior'];

function playOut(seed: number): BattleState {
  return playOutSquad(SQUAD, `sweep-${seed}`, `collect-${seed}`);
}

describe('REQ-LOOT-087 500 battles played by the hero bot', () => {
  it('makes one grave per death hex and only uses the vacated entry for the last drop', () => {
    let victories = 0;
    let looted = 0;
    for (let seed = 0; seed < SEEDS; seed++) {
      const battle = playOut(seed);
      if (battle.outcome !== 'victory') {
        expect(battle.collect).toBeUndefined();
        continue;
      }
      victories++;
      const deathHexes = new Set(
        participantsOf(battle)
          .filter((c) => c.side === 'enemies' && hpOf(c) === 0)
          .map((c) => coordinateKey(positionOf(battle, c))),
      );
      expect(battle.collect!.graves.map((g) => coordinateKey(g.hex)).sort()).toEqual(
        [...deathHexes].sort(),
      );

      for (const grave of [...battle.collect!.graves]) {
        const player = participantsOf(battle).find((c) => c.side === 'heroes')!;
        const around = hexNeighbours(grave.hex).filter((hex) => isFreeHex(battle, hex, player.id));
        if (around.length === 0) continue;
        const entry = around[0];
        moveParticipant(battle, player, { ...entry });
        const before = battle.collect!.items.length;
        const result = applyBattleCommand(
          battle,
          {
            type: 'BATTLE',
            payload: {
              kind: 'hero',
              heroId: player.id,
              atMs: 0,
              action: { kind: 'loot-grave', hex: grave.hex },
            },
          },
          ON,
          { inventory: { current: emptyInventoryState(player.id), events: [] } },
        );
        if (result.events.some((e) => e.type === 'BATTLE_REJECTED')) continue;
        looted++;
        const next = result.battle!;
        const fresh = next.collect!.items.slice(before);
        for (const item of fresh) {
          expect(isPassableHex(next, item.hex)).toBe(true);
          expect(graveAt(next.collect!, item.hex)).toBeNull();
        }
        const entryKey = coordinateKey(entry);
        if (fresh.some((item) => coordinateKey(item.hex) === entryKey)) {
          expect(around.length).toBeGreaterThanOrEqual(3);
          expect(fresh).toHaveLength(around.length);
          expect(coordinateKey(fresh.at(-1)!.hex)).toBe(entryKey);
          expect(positionOf(next, player)).toEqual(grave.hex);
        }
        expect(new Set(next.collect!.items.map((item) => coordinateKey(item.hex))).size).toBe(
          next.collect!.items.length,
        );
        battle.collect = next.collect;
      }
    }
    expect(victories).toBeGreaterThan(50);
    expect(looted).toBeGreaterThan(50);
  }, 240_000);
});
