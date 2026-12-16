import { describe, expect, it } from 'vitest';
import { parseQuestRun } from './quest-state';
import { questAtChest } from './seeker-entrance-setup';
import { savedTokens } from './seeker-test-setup';

describe('CH-P7 the chest keeps its loot only in the stored container', () => {
  it.skip('20 seeds: a new run has container contents and no chest.drop', () => {
    for (let i = 0; i < 20; i += 1) {
      const { doc } = questAtChest(`p7-contents-${i}`);
      const chest = savedTokens(doc).find(({ key }) => key === 'chest')!;
      expect(doc.run.chest, `seed ${i}`).not.toHaveProperty('drop');
      expect(doc.run.chest, `seed ${i}`).not.toHaveProperty('container');
      expect(chest.state.container, `seed ${i}`).toMatchObject({
        status: 'full',
        contents: [expect.any(Array)],
      });
    }
  });

  it('REQ-SAVE-17 refuses an embedded chest drop in a saved run', () => {
    const { doc } = questAtChest('retired-drop');
    const old = { ...doc.run, chest: { ...doc.run.chest, drop: [] } };
    expect(() => parseQuestRun(old)).toThrow('drop');
  });
});
