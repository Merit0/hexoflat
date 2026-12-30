import { EDimension } from '../../../dimensions/dimensions';
import type { StaticBoardDrawing } from '../schemas';

export const SILESIA_EAST_BOARD = {
  id: 'silesia-east',
  dimension: EDimension.EARTH,
  background: '/hex-assets/board-hexes/grass-hex.png',
  legend: {
    '&': { hexobjectKey: 'boulder', instances: 2 },
    A: { hexobjectKey: 'tree' },
    R: { hexobjectKey: 'boulder' },
    '^': { hexobjectKey: 'boulder', instances: 5 },
  },
  // 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17
  rows: [
    '^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^', // r00
    ' ^ . . . & & & . A A . . & & & . . ^', // r01
    '^ . . & & & . . A A A . & & & & . ^', // r02
    ' ^ . . & . . . . . A . . . & & & . ^', // r03
    '^ . & & . R . . . . . R . . & . . ^', // r04
    ' ^ . . & . . . . . & & . . . . A . ^', // r05
    '^ . . . A A . & & . . & . R . A A ^', // r06
    ' > . . . A A . . & & . & & . . . A ^', // r07
    '> . . . . . . . . & & & . . . . . ^', // r08
    ' > A A . . . R . . . . . . A A . . ^', // r09
    '^ A . & & . . A A . . . . A A . . ^', // r10
    ' ^ . . & & & . A . . R . . & . . . ^', // r11
    '^ . . . & & & . . . . . & & & & . ^', // r12
    ' ^ . A . . & & . . . . & & & & . . ^', // r13
    '^ . A A . . . R . A . . & & . . . ^', // r14
    ' ^ . . A A . . . A A . . . . . . . ^', // r15
    '^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^', // r16
  ],
} satisfies StaticBoardDrawing;
