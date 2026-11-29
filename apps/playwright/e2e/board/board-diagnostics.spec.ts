import { expect, test } from '@fixtures';
import { BoardDiagnosticsFeature } from '@features/world/board-diagnostics.feature';

test(
  'server diagnostics stay tied to the held board across a synthetic preview and reload',
  { tag: ['@board'] },
  async () => {
    test.skip(process.env.E2E_BOARD_DIAGNOSTICS !== '1', 'Requires the opt-in dev board panel');
    const board = new BoardDiagnosticsFeature();
    await board.openGeneratedBoard();
    const trace = await board.readServerTrace();
    await board.trySyntheticPreview();
    expect(await board.readServerTrace()).toEqual(trace);
    await board.reloadBoard();
    expect(await board.readServerTrace()).toEqual(trace);
  },
);
