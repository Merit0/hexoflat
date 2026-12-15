import type { BattleCreatureView as BattleCreature } from '@hexoflat/engine/battle/battle-state';
import { hexagonBoard } from '@hexoflat/engine/battle/battle-test-setup';
import { battleBoardMapId } from '@hexoflat/engine/battle/battle-field';
import { battleFieldFromLooks } from '@hexoflat/engine/battle/battle-layout-test-setup';
import type { BattleLayoutDeploy } from './battle-store';

export function testDeploy(
  creatures: BattleCreature[],
  board = hexagonBoard(3),
): BattleLayoutDeploy {
  return {
    setup: {
      id: 'b1',
      seed: 'store-seed',
      field: battleFieldFromLooks(battleBoardMapId('b1'), board),
      creatures,
    },
    zones: { heroes: [], enemies: [] },
    biome: 'crypt',
    place: 'Bone Crypt',
    approach: 'W',
    ambush: false,
    names: { hero: 'Merito' },
  };
}
