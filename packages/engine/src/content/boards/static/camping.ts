import { EDimension } from '../../../dimensions/dimensions';
import type { StaticBoardDrawing } from '../schemas';

export const CAMPING_BOARD = {
  id: 'camping',
  dimension: EDimension.EARTH,
  fog: 'NONE',
  background: '/hex-assets/board-hexes/stone-hex.png',
  legend: {
    B: { hexobjectKey: 'knowledge-book' },
    F: { hexobjectKey: 'fireplace' },
    G: { hexobjectKey: 'homeland-gate', replacement: 'tree' },
    P: { hexobjectKey: 'training-grounds' },
    Q: { hexobjectKey: 'quest-board' },
    S: { hexobjectKey: 'trader-stall' },
    T: { hexobjectKey: 'stash-chest' },
    W: { hexobjectKey: 'wood-and-leaves' },
  },
  // 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17
  rows: [
    '~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r00
    ' ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r01
    '~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r02
    ' ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r03
    '~ ~ ~ ~ ~ ~ ~ G W W W W ~ ~ ~ ~ ~ ~', // r04
    ' ~ ~ ~ ~ ~ ~ W . . . P W ~ ~ ~ ~ ~ ~', // r05
    '~ ~ ~ ~ ~ ~ W . Q . . . W ~ ~ ~ ~ ~', // r06
    ' ~ ~ ~ ~ ~ W . . . . . . W ~ ~ ~ ~ ~', // r07
    '~ ~ ~ ~ ~ W . . . F . . . W ~ ~ ~ ~', // r08
    ' ~ ~ ~ ~ ~ W . . T . S . W ~ ~ ~ ~ ~', // r09
    '~ ~ ~ ~ ~ ~ W . . . B . W ~ ~ ~ ~ ~', // r10
    ' ~ ~ ~ ~ ~ ~ W . . . . W ~ ~ ~ ~ ~ ~', // r11
    '~ ~ ~ ~ ~ ~ ~ W W W W W ~ ~ ~ ~ ~ ~', // r12
    ' ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r13
    '~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r14
    ' ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r15
    '~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', // r16
  ],
} satisfies StaticBoardDrawing;
