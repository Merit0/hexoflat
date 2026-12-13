import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { testGame } from '../world/game-boards-test-setup';
import {
  executeQuestRunCommand,
  type QuestRunCommand,
  type QuestRunInput,
  type QuestRunOutcome,
} from './seeker-commands';
import type { SeekerEntrance } from './cloned-field';
import { createTreasureField, RING_FIXTURE } from './treasure-field-test-setup';
import { HERO, inventoryWith } from './quest-test-setup';
import { seekerProgress } from './seeker-test-setup';

function onFrame(hex: IHexCoordinates): IHexCoordinates {
  return { columnIndex: hex.columnIndex - 9, rowIndex: hex.rowIndex - 4 };
}

export function generatedEntrance(seed: string): SeekerEntrance {
  const field = createTreasureField(seed);
  return {
    start: onFrame(field.start),
    field: {
      origin: 'silesia',
      background: RING_FIXTURE.background,
      exit: onFrame(field.exit),
      tiles: [...field.floor, field.exit].map((hex) => ({ hex: onFrame(hex) })),
    },
  };
}

export function executeTestQuestRunCommand(input: Omit<QuestRunInput, 'game' | 'newBoardId'>) {
  return executeQuestRunCommand({ ...input, game: testGame(), newBoardId: () => 'seeker:test' });
}

export function requireQuestDoc(outcome: QuestRunOutcome) {
  if (!outcome.ok) throw new Error(outcome.code);
  if (!outcome.doc) throw new Error('Expected the quest document');
  return { ...outcome, doc: outcome.doc };
}

export function questAtChest(seed: string, questId = 'seeker-1') {
  let state = requireQuestDoc(
    executeTestQuestRunCommand({
      progress: seekerProgress(questId),
      doc: null,
      entrance: generatedEntrance(seed),
      newSeed: () => seed,
      command: { type: 'QUEST_ENTER', payload: { heroId: HERO, questId } },
    }),
  );
  for (const hex of state.doc.run.trail) {
    state = requireQuestDoc(
      executeTestQuestRunCommand({
        ...state,
        entrance: null,
        newSeed: () => seed,
        command: { type: 'QUEST_STEP', payload: { heroId: HERO, hex } },
      }),
    );
  }
  return state;
}

export function sendAtChest(state: ReturnType<typeof questAtChest>, command: QuestRunCommand) {
  return executeTestQuestRunCommand({
    ...state,
    entrance: null,
    inventory: inventoryWith({}),
    newSeed: () => 'unused',
    command,
  });
}
