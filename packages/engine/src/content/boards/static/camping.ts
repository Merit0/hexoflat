import { EDimension } from '../../../dimensions/dimensions';
import type { StaticBoardDrawing } from '../schemas';

export const CAMPING_BOARD = {
  id: 'camping',
  dimension: EDimension.EARTH,
  fog: 'NONE',
  background: '/hex-assets/board-hexes/stone-hex.png',
  legend: {
    A: { hexobjectKey: 'tree' },
    B: { hexobjectKey: 'knowledge-book' },
    F: { hexobjectKey: 'fireplace' },
    G: { hexobjectKey: 'homeland-gate', replacement: 'tree' },
    P: { hexobjectKey: 'training-grounds' },
    Q: { hexobjectKey: 'quest-board' },
    S: { hexobjectKey: 'trader-stall' },
    T: { hexobjectKey: 'stash-chest' },
  },
  // 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17
  rows: [
    '~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r00
    ' ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r01
    '~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r02
    ' ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r03
    '~ ~ ~ ~ ~ ~ ~ G A A A A ~ ~ ~ ~ ~ ~', // r04
    ' ~ ~ ~ ~ ~ ~ A . . . P A ~ ~ ~ ~ ~ ~', // r05
    '~ ~ ~ ~ ~ ~ A . Q . . . A ~ ~ ~ ~ ~', // r06
    ' ~ ~ ~ ~ ~ A . . . . . . A ~ ~ ~ ~ ~', // r07
    '~ ~ ~ ~ ~ A . . . F . . . A ~ ~ ~ ~', // r08
    ' ~ ~ ~ ~ ~ A . . T . S . A ~ ~ ~ ~ ~', // r09
    '~ ~ ~ ~ ~ ~ A . . . B . A ~ ~ ~ ~ ~', // r10
    ' ~ ~ ~ ~ ~ ~ A . . . . A ~ ~ ~ ~ ~ ~', // r11
    '~ ~ ~ ~ ~ ~ ~ A A A A A ~ ~ ~ ~ ~ ~', // r12
    ' ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r13
    '~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r14
    ' ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r15
    '~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r16
  ],
} satisfies StaticBoardDrawing;
