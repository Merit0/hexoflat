import { EDimension } from '../../../dimensions/dimensions';
import type { StaticBoardDrawing } from '../schemas';

export const SILESIA_WEST_BOARD = {
  id: 'silesia-west',
  dimension: EDimension.EARTH,
  background: '/hex-assets/board-hexes/grass-hex.png',
  legend: {
    A: { hexobjectKey: 'tree', overrides: { regrowMs: 25000 } },
    K: { hexobjectKey: 'mountain' },
    R: { hexobjectKey: 'rock' },
  },
  // 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17
  rows: [
    '^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^', // r00
    ' ^ = = = K K K K K K K K K = = = = =', // r01
    '^ = = = . . A A K K K . . . = = = =', // r02
    ' ^ = = . . A A A . . . . . . . = = =', // r03
    '^ = = . . . A . . . . . . R . . = =', // r04
    ' ^ = = . . . . . . A A . . . . . = =', // r05
    '^ = = = . . . . . A A A . . . . . =', // r06
    ' ^ = = = . . R . . . . . . . . . . >', // r07
    '^ = = . . . . . . . . . . . . . . >', // r08
    ' ^ = = . . A A . . . . R . . . . . >', // r09
    '^ = = . . A A A . . . . . . . . = =', // r10
    ' ^ = = = . . A . . . A A . . . = = =', // r11
    '^ = = = = . . . . . A A A . . = = =', // r12
    ' ^ = = = . . . R . . . . . . = = = =', // r13
    '^ = = = = . . . . . . . . = = = = =', // r14
    ' ^ = = = = = K K K K K K = = = = = =', // r15
    '^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^', // r16
  ],
} satisfies StaticBoardDrawing;
