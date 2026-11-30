import { describe, expect, it } from 'vitest';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { gatesDescent } from './pieces/descent';
import { cellKeys, draftFrom, pieceContext } from './piece-test-setup';
import type { BoardDraft } from './types';

const PARAMS = { kind: 'descent' as const, hexobject: HEXOBJECT_KEYS.DELVE_DESCENT };

function draftOf(rows: string[], deep: number[]): BoardDraft {
  const draft = draftFrom(rows);
  const cells = deep.map((columnIndex) => ({ columnIndex, rowIndex: 1 }));
  draft.regions.push({ id: 'deep', role: 'deep', cells });
  return draft;
}

const descents = (draft: BoardDraft) =>
  cellKeys(draft, (cell) => cell.hexobject?.hexobjectKey === HEXOBJECT_KEYS.DELVE_DESCENT);

describe('GATES:descent', () => {
  it('GATES:descent takes the place of one border wall of the deep room', () => {
    const draft = draftOf(['# # # # #', '# . . . #', '# # # # #'], [1, 2, 3]);
    gatesDescent.run(draft, PARAMS, pieceContext('one'));
    expect(descents(draft)).toHaveLength(1);
    expect(draft.trace.shortfalls).toEqual([]);
  });

  it('GATES:descent places the object the recipe names', () => {
    const draft = draftOf(['# # # # #', '# . . . #', '# # # # #'], [1, 2, 3]);
    const hexobject = HEXOBJECT_KEYS.DELVE_EXIT_PORTAL;
    gatesDescent.run(draft, { ...PARAMS, hexobject }, pieceContext('portal'));
    expect(descents(draft)).toEqual([]);
    expect(cellKeys(draft, (cell) => cell.hexobject?.hexobjectKey === hexobject)).toHaveLength(1);
  });

  it('GATES:descent reports a required shortfall when every wall also touches another room', () => {
    const draft = draftOf(['. . . . .', '# . . . #', '. . . . .'], [1, 2, 3]);
    gatesDescent.run(draft, PARAMS, pieceContext('none'));
    expect(descents(draft)).toEqual([]);
    expect(draft.trace.shortfalls).toMatchObject([
      { ruleId: 'descent', wanted: 1, placed: 0, required: true },
    ]);
  });

  it('GATES:descent reports a required shortfall when the board has no deep room', () => {
    const draft = draftFrom(['# # #', '# . #', '# # #']);
    gatesDescent.run(draft, PARAMS, pieceContext('no-room'));
    expect(draft.trace.shortfalls).toMatchObject([{ ruleId: 'descent', required: true }]);
  });
});
