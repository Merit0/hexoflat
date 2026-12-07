import type { BattleCreature } from '@hexoflat/engine/battle/battle-state';
import { hexagonBoard } from '@hexoflat/engine/battle/battle-test-setup';
import { battleFieldFromLooks } from '@hexoflat/engine/battle/legacy-battle-field';
import type { BattleLayoutDeploy } from './battle-store';

export function testDeploy(
  creatures: BattleCreature[],
  board = hexagonBoard(3),
): BattleLayoutDeploy {
  return {
    setup: { id: 'b1', seed: 'store-seed', field: battleFieldFromLooks(board), creatures },
    zones: { heroes: [], enemies: [] },
    biome: 'crypt',
    place: 'Bone Crypt',
    approach: 'W',
    ambush: false,
    names: { hero: 'Merito' },
  };
}
