import { describe, expect, it } from 'vitest';
import { seekerOpenChest } from './seeker-actions';
import { inventoryWith } from './quest-test-setup';
import { followTruth, must, startQuest } from './seeker-test-setup';
import { questAtChest } from './seeker-entrance-setup';
import { createSeekerChestContainer } from './seeker-chest';

describe('CH-P7 the chest keeps its loot only in the stored container', () => {
  it('20 seeds: a new run has container contents and no chest.drop', () => {
    for (let i = 0; i < 20; i += 1) {
      const { doc } = questAtChest(`p7-contents-${i}`);
      const chest = doc.board.board.tokens.find(({ key }) => key === 'chest')!;
      expect(doc.run.chest, `seed ${i}`).not.toHaveProperty('drop');
      expect(doc.run.chest, `seed ${i}`).not.toHaveProperty('container');
      expect(chest.state.container, `seed ${i}`).toMatchObject({
        status: 'full',
        contents: [expect.any(Array)],
      });
    }
  });

  it('a saved run that has only chest.drop opens with the same loot as its container', () => {
    for (let i = 0; i < 20; i += 1) {
      const state = startQuest('seeker-1', `p7-old-${i}`);
      const end = followTruth(state, 10);
      const drop = createSeekerChestContainer(end.run, end.run.chest!.hex, 'seeker-1-chest-loot')
        .contents![0];
      const legacy = structuredClone(end.run);
      legacy.chest!.drop = drop;
      delete legacy.chest!.container;
      const fresh = must(
        seekerOpenChest(end.progress, end.run, state.board, {
          inventory: inventoryWith({}),
          tableId: 'seeker-1-chest-loot',
        }),
      );
      const old = must(
        seekerOpenChest(end.progress, legacy, state.board, {
          inventory: inventoryWith({}),
          tableId: 'seeker-1-chest-loot',
        }),
      );
      expect(old.events[0].payload, `seed ${i}`).toEqual(fresh.events[0].payload);
    }
  });
});
