import { EDimension } from '../../../dimensions/dimensions';
import type { StaticBoardDrawing } from '../schemas';

export const AURORA_BOARD = {
  id: 'aurora',
  dimension: EDimension.HEAVEN,
  background: '/hex-assets/board-hexes/frost-hex.png',
  legend: {
    O: {
      hexobjectKey: 'heaven-portal',
      replacement: 'boulder',
      overrides: { transitionBoard: 'silesia-north', transitionCrossesDimension: true },
    },
  },
  rows: [
    '~ ~ ~ ~ ~ ^ ^ ^ ^ ^ ^ ^ ~ ~ ~ ~ ~ ~',
    ' ~ ~ ~ ^ ^ * * ^ ^ ^ * * ^ ^ ~ ~ ~ ~',
    '~ ~ ^ * * * * * ^ * * * * * ^ ~ ~ ~',
    ' ~ ^ * * . . : : : : : . * * * ^ ~ ~',
    '~ * * . : : : : : : : : : . * * ~ ~',
    ' * * . : : : % % % % : : : . . * ~ ~',
    '* . : : % % % . . . % % : : . * * ~',
    ' . . : % % . . + + . . % % : . . * ~',
    '. : : % . . . + + + . . % : : . . ~',
    ' . : % % . . . + + . . . . % : . . ~',
    '. : % . . . . + . . . . . . % : . ~',
    ' ~ : % . . . . + . . . . . . % : ~ ~',
    '~ : : . . * . + . . . . . . : : ~ ~',
    ' ~ ~ : . * * . + . . . . * . : ~ ~ ~',
    '~ ~ ~ ^ * . . O . . . * ^ ^ ~ ~ ~ ~',
    ' ~ ~ ~ ~ ^ ^ . . . . ^ ^ ~ ~ ~ ~ ~ ~',
    '~ ~ ~ ~ ~ ~ ^ ^ ^ ^ ~ ~ ~ ~ ~ ~ ~ ~',
  ],
} satisfies StaticBoardDrawing;
