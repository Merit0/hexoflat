export const BOARD_TABLE_RULES = Object.freeze({
  seam: 'Two touching boards share their edge line; step onto any passage hex of it and go on from the hex just past it on the next board.',
  redrawn:
    'When a drawn board is redrawn, set it up again from the new drawing on the next visit; the hero keeps their hex if it is still open ground.',
});
