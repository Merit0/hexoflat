import { EDimension } from '../../../dimensions/dimensions';
import type { StaticBoardDrawing } from '../schemas';

export const SILESIA_SOUTH_BOARD = {
  id: 'silesia-south',
  dimension: EDimension.EARTH,
  background: '/hex-assets/board-hexes/grass-hex.png',
  legend: {
    A: { hexobjectKey: 'tree', overrides: { regrowMs: 25000 } },
    K: { hexobjectKey: 'mountain' },
    R: { hexobjectKey: 'rock' },
    V: {
      hexobjectKey: 'cave-entrance',
      replacement: 'rock',
      overrides: { delveProfileId: 'silesia-cave-south' },
    },
  },
  // 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17
  rows: [
    '^ = = = = = ^ ^ > ^ ^ ^ ^ ^ ^ ^ ^ ^', // r00
    ' ^ = = = = K K . . A A A A K K K K ^', // r01
    '^ = = . . A A . . . A A . . K K K ^', // r02
    ' ^ = . . A A . . . . R V R . . K K ^', // r03
    '^ . . . . . . . . . . . . . . . K ^', // r04
    ' ^ . . R . . . . . . . . . A A . K ^', // r05
    '^ . . . . . = = = . . . . A A . . ^', // r06
    ' ^ . . . . = = = = . . . . . . . . ^', // r07
    '^ . A A . . = = = . . . R . . . K ^', // r08
    ' ^ . A A . . . . . . . . . . . K K ^', // r09
    '^ K . . . . . . . A A . . . . K K ^', // r10
    ' ^ K . . . R . . A A A . . . . K K ^', // r11
    '^ K K . . . . . . . . . . . K K K ^', // r12
    ' ^ K K . . . . . . . . . . K K K K ^', // r13
    '^ K K K K . . . . . . . K K K K K ^', // r14
    ' ^ K K K K K K . . . K K K K K K K ^', // r15
    '^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^', // r16
  ],
} satisfies StaticBoardDrawing;
