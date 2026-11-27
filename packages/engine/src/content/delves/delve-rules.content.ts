export const DELVE_TABLE_RULES = Object.freeze({
  open: 'Pay the entry price of a free entrance and lay out a new cave for it.',
  resume: 'Walk into an open entrance and stand where you stood when you went away.',
  leave: 'Walk out through the entrance for free and put the whole cave back in the box.',
  levels:
    'A cave is a chain of boards: the riddle board first, then as many cave boards as its dice say, and the board of the boss last.',
  descend:
    'Pay the entry price of the way down, lay out the next board if you were never there, and stand beside its way up.',
  ascend: 'Walk back up to the board above for free and stand where you stood when you went down.',
  entryQuest:
    'Pay the Seeker card’s entry price, solve it on a copy of the entrance board, then return to the same hex and uncover the way down.',
  returnScroll:
    'Use the Return Scroll outside battle to go to camp and use its matching portal to return to the same hex on the saved level.',
  flee: 'Use the Return Scroll during a delve battle to go to camp with your current hearts and no loot, then put the cave away and lock its entrance until the marked day.',
  boss: 'Read the loot of the boss one map tier higher than the rest of its cave.',
  bossExit:
    'After the boss falls, uncover the free exit portal and lock the delve entrance for its cooldown when you leave the delve.',
  guardedChest:
    'When you try to open a guarded chest, fight all its living guards, then open it to take the key for that board.',
  lockedDescent:
    'Spend the key from this board to unlock its way down, and return any unused keys when you put the cave away.',
  watchers:
    'When you step within N hexes of a squad token, stop and fight every squad whose zone covers your hex.',
  death: 'When the hero falls, put the cave back in the box and lock its entrance.',
  cooldown: 'A locked entrance opens again on the game day written on its lock.',
  gameDay: 'A game day ends when you have spent 500 Will during it.',
  willCapacity: 'You never hold more than 500 Will, whatever you wear.',
});
