import { describe, expect, it } from 'vitest';
import { CONTENT } from '../content/content-map';
import { EHexActionType, TOOL_ACTIONS } from '../enums/hex-action-type';
import { idAt, TREE } from '../world/drawn-token-test-setup';
import { besideCell, stateOf } from './back-face-test-setup';
import { harvest, offeredTo, toolRun } from './harvest-test-setup';

describe('REQ-RT-001 REQ-RT-003 the shipped resources', () => {
  it('REQ-RT-001 CUT costs 1 Will and MINE costs 2 Will', () => {
    const { CUT, MINE } = EHexActionType;
    expect(CONTENT.tree.actions?.[CUT]).toMatchObject({ requiredTool: 'axe', willCost: 1 });
    expect(CONTENT.rock.actions?.[MINE]).toMatchObject({ requiredTool: 'pickaxe', willCost: 2 });
    expect(CONTENT.mountain.actions?.[MINE]).toMatchObject({ willCost: 2 });
  });

  it('REQ-RT-003 no shipped kind can be harvested yet', () => {
    const harvestable = Object.values(CONTENT).filter(
      ({ actions, twoSided }) => twoSided && TOOL_ACTIONS.some((action) => actions?.[action]),
    );
    expect(harvestable).toEqual([]);
  });

  it('REQ-RT-019 the axe finds no action on the shipped tree', () => {
    const { run, axe } = toolRun(besideCell(TREE, '4:5'));
    const before = stateOf(run);
    expect(offeredTo(run, idAt(TREE))).toEqual([]);
    expect(harvest(run, axe, idAt(TREE), EHexActionType.CUT)).toMatchObject({
      ok: false,
      code: 'INVALID_ACTION',
    });
    expect(stateOf(run)).toEqual(before);
  });
});
