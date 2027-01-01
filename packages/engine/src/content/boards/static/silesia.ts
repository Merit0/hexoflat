import { EDimension } from '../../../dimensions/dimensions';
import type { StaticBoardDrawing } from '../schemas';

export const SILESIA_BOARD = {
  id: 'silesia',
  dimension: EDimension.EARTH,
  background: '/hex-assets/board-hexes/grass-hex.png',
  legend: {
    '&': { hexobjectKey: 'boulder', instances: 5 },
    A: { hexobjectKey: 'tree' },
    C: { hexobjectKey: 'camping-entrance', replacement: 'tree' },
    R: { hexobjectKey: 'boulder' },
    V: {
      hexobjectKey: 'cave-entrance',
      replacement: 'boulder',
      overrides: { delveProfileId: 'silesia-cave-north' },
    },
    '^': { hexobjectKey: 'boulder', instances: 5 },
  },
  // 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17
  rows: [
    '~ ^ ^ ^ ^ ^ ^ ^ > ^ ^ ^ ^ ^ ^ ^ ^ ~', // r00
    ' ^ . . . A A . . . . . & & & & & & ^', // r01
    '^ . = . A . . . . . R . . = & & & ^', // r02
    ' ^ . = . . . A A A A V . . = = & & ^', // r03
    '^ . . . . . . A A A A A R . . . & ^', // r04
    ' ^ . = . . A A A A C A A . . A . & ^', // r05
    '^ . = = . A A A A . . A A A A . . ^', // r06
    ' > . . . . . A A . . . A . . A A . >', // r07
    '> . . . . . . . . . . . R . . . . >', // r08
    ' > . . . . A A A . . A A A . . A . >', // r09
    '^ . . . A A A A . A A . A A . A . ^', // r10
    ' ^ . = . A A A A . . A . . A . A . ^', // r11
    '^ . = . . A A . . . A A A . . A . ^', // r12
    ' ^ . = = . A A . . . . A A A . A & ^', // r13
    '^ . = = . . A A . A . A A A A A & ^', // r14
    ' ^ . . . . . . . . A A A A A & & & ^', // r15
    '~ ^ ^ ^ ^ ^ ^ ^ > ^ ^ ^ ^ ^ ^ ^ ^ ~', // r16
  ],
} satisfies StaticBoardDrawing;
