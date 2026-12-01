export const BOARD_TABLE_RULES = Object.freeze({
  seam: 'Two touching boards share their edge line; step onto any passage hex of it and go on from the hex just past it on the next board.',
  redrawn:
    'When a drawn board is redrawn, set it up again from the new drawing on the next visit; the hero keeps their hex if it is still open ground.',
  playerChanges:
    'Set a drawn board up from its current drawing, then put back what the hero changed on it; drop a change to a token that is no longer drawn, and move a hero whose hex is now blocked to the nearest open hex.',
});
