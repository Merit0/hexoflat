import { apiClient } from '@/api/client';
import { knowledgePanelMode } from '@/composables/use-knowledge-panel';
import { inventorySession } from '@/services/inventory/inventory-session';
import { applyProgress, settleInventorySync } from '@/services/inventory/inventory-sync';
import type { ProjectedAggregate } from '@/services/player/player-socket';
import { questBoardProjection, questProjection } from '@/services/quests/quest-projection';
import { questRun } from '@/services/quests/quest-run-projection';
import { buildQuestField } from '@/services/quests/quest-field-model';
import { stepQuest } from '@/services/quests/quest-run-commands';
import { seekerCardOf } from '@hexoflat/engine/quests/seeker-content';
import { useHeroStore } from '@/stores/hero-store';
import type {
  TestHexCoordinates,
  TestQuestField,
  TestQuestFixture,
  TestQuests,
} from './test-api.types';

export interface QuestHexPoint {
  x: number;
  y: number;
}

let hexProbe: ((hex: { columnIndex: number; rowIndex: number }) => QuestHexPoint | null) | null =
  null;

export function registerQuestHexProbe(probe: typeof hexProbe): void {
  hexProbe = probe;
}

async function setQuestsOnServer(fixture: TestQuestFixture): Promise<void> {
  if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
  await settleInventorySync();
  let answer: { aggregates: { progress?: ProjectedAggregate } };
  try {
    answer = await apiClient.post<typeof answer>('/player/dev/quest-fixture', fixture, {
      headers: { 'X-Player-Session': inventorySession.sessionToken ?? '' },
    });
  } catch (error) {
    throw new Error(
      `Quest fixture refused (start the API with HEXOFLAT_E2E_FIXTURES=1): ${String(error)}`,
    );
  }
  applyProgress(answer.aggregates.progress);
}

export const questTestApi = {
  getQuests(): TestQuests {
    const log = questProjection.value;
    return { active: log.active.map((entry) => ({ ...entry })), done: { ...log.done } };
  },
  getQuestBoard: () => questBoardProjection.value,
  async solveFirstSeekerTrail(): Promise<void> {
    if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
    const firstTrail = seekerCardOf('seeker-1')!;
    for (let remaining = firstTrail.params.steps; remaining >= 0; remaining -= 1) {
      const run = questRun.value;
      if (run?.offerId !== firstTrail.id) throw new Error('The First Trail is not open');
      if (run.chest) return;
      const next = buildQuestField(run).hexes.find(
        ({ step, number }) => step && !step.back && number === run.path.length + 1,
      );
      if (!next) throw new Error('No revealed hex continues the First Trail');
      const outcome = await stepQuest(next.hex);
      if (!outcome.ok) throw new Error(`First Trail step refused: ${outcome.reason}`);
    }
    throw new Error('The First Trail did not reach a chest');
  },
  async followQuestApproach(route: TestHexCoordinates[]): Promise<void> {
    if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
    const hero = useHeroStore();
    for (const hex of route) {
      if (!(await hero.moveHeroTo(hex)))
        throw new Error(`Quest approach stopped before ${JSON.stringify(hex)}`);
    }
  },
  getOpenQuestBoard(): boolean {
    return knowledgePanelMode.value === 'quests';
  },
  setQuests: setQuestsOnServer,
  getQuestField(): TestQuestField | null {
    const run = questRun.value;
    if (!run) return null;
    const model = buildQuestField(run);
    return {
      exit: model.exit,
      border: model.border,
      terrain: model.terrain.map(({ hex, terrain }) => ({ hex, terrain })),
      fog: model.fog.map((hex) => ({ columnIndex: hex.columnIndex, rowIndex: hex.rowIndex })),
      phase: run.phase,
      outcome: run.outcome,
      position: run.position,
      path: run.path.map((step) => step.number),
      pathHexes: run.path.map((step) => step.hex),
      hintHex: run.hintHex,
      chest: run.chest ? run.chest.hex : null,
      chestEmpty: model.chestEmpty,
      ground: model.ground.map((stack) => ({
        hex: stack.hex,
        itemKey: stack.itemKey,
        quantity: stack.amount,
      })),
      stepCost: run.stepCost,
      backCost: run.backCost,
      hexes: model.hexes.map((cell) => ({
        hex: cell.hex,
        number: cell.number,
        hint: cell.hint,
        footprint: cell.footprint,
        step: cell.step,
      })),
    };
  },
  getQuestHexPoint(columnIndex: number, rowIndex: number): QuestHexPoint | null {
    return hexProbe ? hexProbe({ columnIndex, rowIndex }) : null;
  },
};
