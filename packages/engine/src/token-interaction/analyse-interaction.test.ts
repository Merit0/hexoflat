import { describe, expect, it } from 'vitest';
import { CONTENT } from '../content/content-map';
import { EHexActionType } from '../enums/hex-action-type';
import { analyseInteraction } from './analyse-interaction';

const PORTAL = { actions: { [EHexActionType.ENTER]: {} } };

describe('REQ-GATE-011 the common actions of two token types', () => {
  it('REQ-GATE-011 a tool that can enter and a target with ENTER share ENTER', () => {
    expect(analyseInteraction({ capabilities: { canEnter: true } }, PORTAL)).toEqual(['ENTER']);
  });

  it('REQ-GATE-052 a target that names its tool accepts only that tool', () => {
    const gate = { actions: { [EHexActionType.ENTER]: { requiredTool: 'key' } } };
    const enters = { capabilities: { canEnter: true } };
    expect(analyseInteraction({ ...enters, kind: 'key' }, gate)).toEqual(['ENTER']);
    expect(analyseInteraction({ ...enters, kind: 'hand' }, gate)).toEqual([]);
  });

  it('REQ-GATE-011 no kind except the hand has canEnter', () => {
    const kinds = Object.entries(CONTENT)
      .filter(([, entry]) => JSON.stringify(entry).includes('"canEnter":true'))
      .map(([kind]) => kind);

    expect(kinds).toEqual(['hand']);
  });
});

describe('REQ-GATE-012 no common action gives an empty list', () => {
  it.each([
    ['a tool that cannot enter', { capabilities: {} }, PORTAL],
    ['a tool that forbids entry', { capabilities: { canEnter: false } }, PORTAL],
    ['a target with other actions', { capabilities: { canEnter: true } }, { actions: {} }],
    ['a target without actions', { capabilities: { canEnter: true } }, {}],
  ])('REQ-GATE-012 %s', (_case, tool, target) => {
    expect(analyseInteraction(tool, target)).toEqual([]);
  });
});
