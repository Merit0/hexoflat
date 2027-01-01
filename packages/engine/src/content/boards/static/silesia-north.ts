import { EDimension } from '../../../dimensions/dimensions';
import type { StaticBoardDrawing } from '../schemas';

export const SILESIA_NORTH_BOARD = {
  id: 'silesia-north',
  dimension: EDimension.EARTH,
  background: '/hex-assets/board-hexes/grass-hex.png',
  legend: {
    '&': { hexobjectKey: 'boulder', instances: 3 },
    A: { hexobjectKey: 'tree' },
    O: { hexobjectKey: 'heaven-portal', replacement: 'boulder' },
    R: { hexobjectKey: 'boulder' },
    V: {
      hexobjectKey: 'cave-entrance',
      replacement: 'boulder',
      overrides: { delveProfileId: 'silesia-cave-west' },
    },
    '^': { hexobjectKey: 'boulder', instances: 5 },
  },
  // 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17
  rows: [
    '^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^', // r00
    ' ^ . & & & & . . . & & & & & & & . ^', // r01
    '^ . & & & . . & & & & . . & & & . ^', // r02
    ' ^ . & & . . & & & . . . . . . & . ^', // r03
    '^ . & . A . & & . . O . . & & . . ^', // r04
    ' ^ . . . . . & . . . . . . . & & & ^', // r05
    '^ . & . A A . . . . A A . . . & & ^', // r06
    ' ^ . & & A A . . & & A R . . . . . ^', // r07
    '^ . . & & . . . & & & & . . . . . ^', // r08
    ' ^ A A . & . . . . . & & & . . & . ^', // r09
    '^ A A A . . . A . . . & & . . & & ^', // r10
    ' ^ . . . . . A A A . . . R V R & & ^', // r11
    '^ . & & . . A A . . . . . . & & & ^', // r12
    ' ^ = = & & . . . A A . & & & & & . ^', // r13
    '^ = = . . & . . A . & & & . . . . ^', // r14
    ' ^ = = = . . . . . . . . . . . . . ^', // r15
    '^ ^ ^ ^ ^ ^ ^ ^ > ^ ^ ^ ^ ^ ^ ^ ^ ^', // r16
  ],
} satisfies StaticBoardDrawing;
