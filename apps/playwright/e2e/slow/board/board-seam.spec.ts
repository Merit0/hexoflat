import { test } from '@fixtures';
import { BoardExitFeature } from '@features/world/board-exit.feature';

test.describe('board seam', { tag: ['@board'] }, () => {
  test('REQ-BOARD-013 the top hex of a three-hex passage leads across and back along the same row', async () => {
    test.setTimeout(120_000);
    await new BoardExitFeature().verifyWidePassageKeepsTheRow();
  });
});
