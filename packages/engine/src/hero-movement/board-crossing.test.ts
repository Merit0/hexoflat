import { expect, it } from 'vitest';
import { drawnBoard } from '../board-setup/drawn-board-test-setup';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { inTestGame, putTestToken } from '../world/game-boards-test-setup';
import { planBoardCrossing } from './board-crossing';

const EXIT = { columnIndex: 1, rowIndex: 0 };
const BEHIND = { columnIndex: 2, rowIndex: 0 };

function crossing(blocked: boolean) {
  const { map } = inTestGame(
    drawnBoard({
      ...SILESIA_BOARD,
      legend: {},
      rows: ['~ > . ~', ' ^ ^ ^ ~'],
    }),
  );
  if (blocked)
    putTestToken(map, map.tileAt(BEHIND)!, HexObjectFactory.create('tree-1', HEXOBJECT_KEYS.TREE));
  return planBoardCrossing(map, EXIT, 'silesia', { combatActive: false });
}

it('REQ-RESOURCE-005 the hero rests on the free cell beside the exit', () => {
  expect(crossing(false)).toMatchObject({ ok: true, crossing: { restingSpot: BEHIND } });
});

it('REQ-RESOURCE-005 the hero never rests on the cell of a tree', () => {
  expect(crossing(true)).toMatchObject({ ok: true, crossing: { restingSpot: null } });
});
