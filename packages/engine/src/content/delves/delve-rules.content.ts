export const DELVE_TABLE_RULES = Object.freeze({
  open: 'Pay the entry price of a free entrance and lay out a new cave for it.',
  resume: 'Walk into an open entrance and stand where you stood when you went away.',
  leave: 'Walk out through the entrance for free and put the whole cave back in the box.',
  death: 'When the hero falls, put the cave back in the box and lock its entrance.',
  exhaustion:
    'When your Will is 0 after an action or a battle inside a cave, go to the camp and lock its entrance, unless you stand on the hex where you first came in.',
  cooldown: 'A locked entrance opens again on the game day written on its lock.',
  gameDay: 'A game day ends when you have spent 500 Will during it.',
  willCapacity: 'You never hold more than 500 Will, whatever you wear.',
});
