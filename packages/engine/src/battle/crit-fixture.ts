import { BATTLE_RULES } from './battle-content';
import type { BattleState } from './battle-state';
import { isFreeHex } from './battle-board';
import { hexNeighbours } from './hex-battle-geom';
import { deriveStream } from '../utils/random-seeded';
import {
  clearBattleCell,
  moveParticipant,
  participantsOf,
  positionOf,
  retainParticipants,
  setParticipantHealth,
  setShields,
  setHands,
} from './participants';

export function prepareCritTarget(battle: BattleState): void {
  const hero = participantsOf(battle).find((creature) => creature.side === 'heroes');
  const target = participantsOf(battle).find(
    (creature) => creature.side === 'enemies' && creature.hp > 0,
  );
  if (!hero || !target || battle.phase === 'ended') throw new Error('No living critical target');
  const spot = hexNeighbours(positionOf(battle, hero)).find((hex) =>
    isFreeHex(battle, hex, target.id),
  );
  if (!spot) throw new Error('No adjacent critical target hex');
  retainParticipants(battle, [hero.id, target.id]);
  clearBattleCell(battle, positionOf(battle, hero));
  clearBattleCell(battle, spot);
  moveParticipant(battle, target, spot);
  setParticipantHealth(target, 30, 30);
  setHands(target, { right: null, left: null });
  battle.order = [hero.id, target.id];
  battle.activeId = hero.id;
  battle.turnIndex = 0;
  battle.phase = 'act';
  battle.turnWill = BATTLE_RULES.willPerTurn;
  battle.pending = [];
  battle.reaction = undefined;
  setShields(battle, []);
  battle.struckHands = [];
  battle.undo = [];
  for (let index = battle.strikeSeq; index < battle.strikeSeq + 10_000; index++) {
    const rng = deriveStream(battle.seed, `combat:${battle.id}:strike:${index + 1}:crit`);
    if (rng() < 0.02) {
      battle.strikeSeq = index;
      return;
    }
  }
  throw new Error('No favourable critical roll');
}
