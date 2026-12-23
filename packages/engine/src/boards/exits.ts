export const EXIT_SIDES = ['N', 'S', 'W', 'E'] as const;
export type ExitSide = (typeof EXIT_SIDES)[number];

export const OPPOSITE_SIDE: Readonly<Record<ExitSide, ExitSide>> = Object.freeze({
  N: 'S',
  S: 'N',
  W: 'E',
  E: 'W',
});
