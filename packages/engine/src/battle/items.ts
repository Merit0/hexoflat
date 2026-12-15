import { usePriceFor } from '../inventory/use-price';
import { battleHeroStats } from './hero-stats';
import type { DomainEvent } from '../commands/types';
import type { BattleRules } from './battle-content';
import type { BattleCreature, BattleHand, BattleState } from './battle-state';
import { BATTLE_ITEMS, battleItem, hexobjectOfBattleItem } from './battle-catalogue';
import { reject, spendTurnWill, type BattleRejection } from './battle-rejection';
import { heal, hpOf, setBag, setHand, setHands as writeHands } from './participants';
import { consumeFromDraft, type IInventoryDraft } from '../inventory/apply-stock';

export function swapItem(
  state: BattleState,
  actor: BattleCreature,
  hand: BattleHand,
  bagIndex: number,
  rules: BattleRules,
): DomainEvent[] | BattleRejection {
  const incoming = actor.bag[bagIndex];
  if (!incoming) return reject('NO_SUCH_ITEM');
  const refused = spendTurnWill(state, rules.swap);
  if (refused) return refused;

  const outgoing = actor.hands[hand];
  const bag = actor.bag.filter((_, index) => index !== bagIndex);
  if (outgoing) bag.push(outgoing);
  setBag(actor, bag);
  setHand(actor, hand, incoming);
  state.undo = [];
  return [
    {
      type: 'ITEM_SWAPPED',
      payload: {
        creatureId: actor.id,
        hand,
        taken: incoming.key,
        stowed: outgoing?.key ?? null,
        cost: rules.swap,
        willLeft: state.turnWill,
      },
    },
  ];
}

export function useItem(
  state: BattleState,
  actor: BattleCreature,
  hand: BattleHand,
  inventory?: IInventoryDraft,
): DomainEvent[] | BattleRejection {
  const item = actor.hands[hand];
  if (!item) return reject('NO_SUCH_ITEM');
  if (!item.heal || !item.usePrice) return reject('NOT_USABLE');
  const cost = usePriceFor(item, battleHeroStats(actor));
  if (state.turnWill < cost) return { rejected: 'INSUFFICIENT_WILL', cost, left: state.turnWill };
  if (inventory?.current?.heroId === actor.id) {
    const key = hexobjectOfBattleItem(item.key);
    if (!key || !consumeFromDraft(inventory, key, 1, hand === 'right' ? 'weapon' : 'shield')) {
      return reject('NO_SUCH_ITEM');
    }
  }

  state.turnWill -= cost;
  const healed = heal(actor, item.heal);
  setHand(actor, hand, null);
  state.undo = [];
  return [
    {
      type: 'ITEM_USED',
      payload: {
        creatureId: actor.id,
        hand,
        itemKey: item.key,
        healed,
        hp: hpOf(actor),
        cost,
        willLeft: state.turnWill,
      },
    },
  ];
}

export function setHands(
  state: BattleState,
  actor: BattleCreature,
  wanted: Record<BattleHand, string | null>,
  rules: BattleRules,
  tokenIds?: Record<BattleHand, string | null>,
  prepare?: (
    actor: BattleCreature,
    hands: BattleCreature['hands'],
  ) => BattleCreature['hands'] | null,
): DomainEvent[] | BattleRejection {
  const hands = Object.keys(wanted) as BattleHand[];
  if (hands.some((hand) => wanted[hand] !== null && !BATTLE_ITEMS[wanted[hand]])) {
    return reject('NO_SUCH_ITEM');
  }
  if (tokenIds) {
    const ids = hands.flatMap((hand) => (tokenIds[hand] ? [tokenIds[hand]] : []));
    const available = [...Object.values(actor.hands), ...actor.bag];
    if (
      new Set(ids).size !== ids.length ||
      hands.some(
        (hand) =>
          tokenIds[hand] &&
          !available.some(
            (item) => item?.key === wanted[hand] && item.token?.id === tokenIds[hand],
          ),
      )
    )
      return reject('NO_SUCH_ITEM');
  }
  const changed = hands.filter(
    (hand) =>
      (actor.hands[hand]?.key ?? null) !== wanted[hand] ||
      (tokenIds && (actor.hands[hand]?.token?.id ?? null) !== tokenIds[hand]),
  );
  if (changed.length === 0) return [];
  const cost = rules.swap * changed.length;
  if (state.turnWill < cost) return { rejected: 'INSUFFICIENT_WILL', cost, left: state.turnWill };

  const next = { ...actor.hands };
  const bag = [...actor.bag];
  for (const hand of changed) {
    const outgoing = actor.hands[hand];
    if (outgoing) bag.push(outgoing);
  }
  for (const hand of changed) {
    const incoming = wanted[hand];
    let item = incoming ? battleItem(incoming) : null;
    if (incoming) {
      const inBag = bag.findIndex(
        (item) => item.key === incoming && (!tokenIds?.[hand] || item.token?.id === tokenIds[hand]),
      );
      if (inBag >= 0) [item] = bag.splice(inBag, 1);
    }
    next[hand] = item;
  }
  const prepared = prepare ? prepare(actor, next) : next;
  if (!prepared) return reject('HANDS_MISMATCH');
  spendTurnWill(state, cost);
  writeHands(actor, prepared);
  setBag(actor, bag);
  state.undo = [];
  return [
    {
      type: 'HANDS_SET',
      payload: {
        creatureId: actor.id,
        right: actor.hands.right?.key ?? null,
        left: actor.hands.left?.key ?? null,
        ...(tokenIds ? { tokenIds } : {}),
        cost,
        willLeft: state.turnWill,
      },
    },
  ];
}
