export const DELVE_TABLE_RULES = Object.freeze({
  open: 'Pay the entry price of a free entrance and lay out a new cave for it.',
  resume: 'Walk into an open entrance and stand where you stood when you went away.',
  leave: 'Walk out through the entrance for free and put the whole cave back in the box.',
  levels:
    'A cave is a chain of boards: the riddle board first, then as many cave boards as its dice say, and the board of the boss last.',
  descend:
    'Pay the entry price of the way down, lay out the next board if you were never there, and stand beside its way up.',
  ascend: 'Walk back up to the board above for free and stand where you stood when you went down.',
  boss: 'Read the loot of the boss one map tier higher than the rest of its cave.',
  death: 'When the hero falls, put the cave back in the box and lock its entrance.',
  cooldown: 'A locked entrance opens again on the game day written on its lock.',
  gameDay: 'A game day ends when you have spent 500 Will during it.',
  willCapacity: 'You never hold more than 500 Will, whatever you wear.',
});
