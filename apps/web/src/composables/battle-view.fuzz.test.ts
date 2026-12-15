import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { BATTLE_HANDS } from '@hexoflat/engine/battle/battle-state';
import { BATTLE_RULES } from '@hexoflat/engine/battle/battle-content';
import { enemyCreature } from '@hexoflat/engine/battle/battle-catalogue';
import { hero, skeleton } from '@hexoflat/engine/battle/battle-test-setup';
import { hexNeighbours } from '@hexoflat/engine/battle/hex-battle-geom';
import { createSeededRandom } from '@hexoflat/engine/utils/random-seeded';
import { localBattle } from '@/test-support/local-battle';
import { useBattleStore } from '@/stores/battle-store';
import { testDeploy } from '@/stores/battle-store.fixture';
import { battleTapActions } from './battle-board-tap';
import { buildBattleView } from './battle-view';
import type { BattleUiState } from './battle-view-types';

const SEEDS = Array.from({ length: 60 }, (_, n) => n);
const NAMES: Record<string, string> = { hero: 'Merito' };

function view(ui: BattleUiState) {
  const store = localBattle().store;
  return buildBattleView({
    deploy: store.deploy,
    projection: store.projection,
    localHeroIds: store.localHeroIds,
    lastHeroEvents: store.lastHeroEvents,
    turnStartWill: store.turnStartWill,
    revealedShields: store.revealedShields,
    ui,
    rules: BATTLE_RULES,
    nameOf: (id) => NAMES[id] ?? id,
  });
}

function checkView(built: ReturnType<typeof view>, will: number): string[] {
  const problems: string[] = [];
  const card = built.hero;
  if (card) {
    if (!Number.isFinite(card.turnCost) || card.turnCost < 0)
      problems.push(`cost ${card.turnCost}`);
    if (card.costTooHigh !== card.turnCost > will)
      problems.push('costTooHigh disagrees with the cost');
    if (card.will < 0 || card.will > card.willCap + 40) problems.push(`will ${card.will}`);
    if (card.state === 'defend' && !card.defend) problems.push('defend card without defend');
    if (card.state === 'aim' && !card.aim) problems.push('aim card without aim');
  }
  const tool = built.board?.tool;
  if (tool && (tool.price < 0 || !Number.isFinite(tool.price)))
    problems.push(`tool price ${tool.price}`);
  for (const mark of built.board?.overlay.marks ?? []) {
    if (!Number.isInteger(mark.hex.columnIndex) || !Number.isInteger(mark.hex.rowIndex))
      problems.push('bad mark');
  }
  return problems;
}

describe('battle view model under random play', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it.each(SEEDS)(
    'builds every card, tool hex, overlay and cost without nonsense in game %i',
    async (n) => {
      const problems: string[] = [];
      const rng = createSeededRandom({ seed: `view-fuzz-${n}`, counter: 0 });
      const store = localBattle().store;
      store.prepare(
        testDeploy([
          hero({ columnIndex: 9, rowIndex: 8 }, { hp: 12, maxHp: 12 }),
          skeleton('s1', { columnIndex: 11, rowIndex: 8 }),
          enemyCreature('skeleton-king', 'k', { columnIndex: 7, rowIndex: 9 }),
          enemyCreature('skeleton-archer', 'a', { columnIndex: 7, rowIndex: 5 }),
        ]),
        ['hero'],
      );
      await store.start();
      for (let step = 0; step < 160 && localBattle().state()?.phase !== 'ended'; step++) {
        const projection = store.projection!;
        const me = projection.creatures.find((c) => c.id === 'hero')!;
        const around = hexNeighbours(me.pos);
        const ui: BattleUiState = {
          stage: rng() < 0.5 ? 'move' : 'action',
          mode: rng() < 0.5 ? 'move' : 'strike',
          hand: rng() < 0.2 ? null : BATTLE_HANDS[Math.floor(rng() * 2)],
          swapHand: 'left',
          hover: around[Math.floor(rng() * 6)],
          toolAt: rng() < 0.5 ? null : around[Math.floor(rng() * 6)],
        };
        ui.mode = ui.stage === 'action' ? 'strike' : 'move';
        try {
          const built = view(ui);
          problems.push(...checkView(built, projection.turnWill));
        } catch (error) {
          problems.push(`view threw at ${n}:${step}: ${(error as Error).message}`);
          break;
        }
        const actions = battleTapActions({
          projection: store.projection,
          localHeroIds: store.localHeroIds,
          mode: ui.mode,
          hex: around[Math.floor(rng() * 6)],
          rules: BATTLE_RULES,
        });
        if (actions.length) await localBattle().actAll(actions, step * 300);
        else if (store.needsEnemyTurn) await localBattle().runEnemyTurn(step * 300);
        else if (rng() < 0.3) await localBattle().act({ kind: 'end-turn' }, step * 300);
        else if (store.projection?.reaction)
          await localBattle().act({ kind: 'reaction-timeout' }, step * 300);
        store.setAnimating(false);
      }
      expect(problems.slice(0, 8)).toEqual([]);
    },
  );
});
