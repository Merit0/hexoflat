import { describe, expect, it } from 'vitest';
import { NoArrivalError } from '@hexoflat/engine';
import { noArrivalLine } from './no-arrival-log';

describe('REQ-JR-04 a missing hero cell is logged with its code and step', () => {
  it('REQ-JR-04 NO_ARRIVAL names the step, the board and the map', () => {
    expect(noArrivalLine(new NoArrivalError('TRAVEL', 'camping', 'map-1'))).toBe(
      'NO_ARRIVAL step=TRAVEL board=camping map=map-1',
    );
  });

  it('REQ-JR-04 other errors are left to their own handler', () => {
    expect(noArrivalLine(new Error('other'))).toBeNull();
    expect(noArrivalLine('FORBIDDEN')).toBeNull();
  });
});
