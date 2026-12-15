import { prepareCritTarget } from './crit-fixture';
import { z } from 'zod';
import type { BattleState } from './battle-state';
import { isFreeHex } from './battle-board';
import { battleHexLook } from './battle-field';
import { battleDistance, hexNeighbours, sameHex } from './hex-battle-geom';
import { parseCoordinateKey } from '../boards/board-cell-map';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { enterCollectPhase } from './collect';
import { issueTask } from './timed-task';
import { performAction } from './perform-action';
import { BATTLE_RULES } from './battle-content';
import { carriesUniqueDrops } from '../containers/unique-drops';
import { lootTableOf } from '../content/loot-tables.content';
import { lootTableIdOfKind } from './battle-catalogue';
import { BASIS_POINTS } from '../tokens/token-keys';
import {
  battleCellAt,
  clearBattleCell,
  fieldOf,
  moveParticipant,
  participantsOf,
  positionOf,
  retainParticipants,
  setHp,
  setShields,
  setHands,
} from './participants';

export const battleFixtureSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('trophy-target') }).strict(),
  z.object({ kind: z.literal('crit-target') }).strict(),
  z.object({ kind: z.literal('shield-strike'), openDirections: z.boolean().optional() }).strict(),
  z.object({ kind: z.literal('saw-task') }).strict(),
  z.object({ kind: z.literal('hero-turn'), will: z.number().int().min(0).max(50) }).strict(),
  z.object({ kind: z.literal('enemy-turn'), will: z.number().int().min(0).max(50) }).strict(),
  z
    .object({
      kind: z.literal('crowd'),
      adjacent: z.number().int().min(0).max(6),
      far: z.number().int().min(0).max(6),
    })
    .strict(),
  z
    .object({ kind: z.literal('hold-window'), extraMs: z.number().int().min(0).max(600_000) })
    .strict(),
  z.object({ kind: z.literal('finish'), outcome: z.enum(['victory', 'defeat']) }).strict(),
  z
    .object({ kind: z.literal('hero-base-crit'), heroBaseCrit: z.number().int().min(0).max(100) })
    .strict(),
  z.object({ kind: z.literal('force-unique-drops') }).strict(),
]);

export type BattleFixture = z.infer<typeof battleFixtureSchema>;

function floorHexes(battle: BattleState): IHexCoordinates[] {
  const field = fieldOf(battle);
  return Object.keys(field.cells)
    .map(parseCoordinateKey)
    .filter((hex) => battleHexLook(field, hex) === 'floor');
}

function clearTurnState(battle: BattleState, will: number): void {
  battle.turnIndex = 0;
  battle.phase = 'act';
  battle.turnWill = will;
  battle.pending = [];
  battle.reaction = undefined;
  battle.task = undefined;
  setShields(battle, []);
  battle.struckHands = [];
  battle.undo = [];
  battle.wounds = {};
}

function giveHeroTurn(battle: BattleState, will: number): void {
  const hero = participantsOf(battle).find((creature) => creature.side === 'heroes');
  if (!hero) throw new Error('No hero in the battle');
  battle.order = [hero.id, ...battle.order.filter((id) => id !== hero.id)];
  battle.activeId = hero.id;
  clearTurnState(battle, will);
}

function giveEnemyTurn(battle: BattleState, will: number): void {
  const living = participantsOf(battle).filter((c) => c.side === 'enemies' && c.hp > 0);
  const enemy = living.find((c) => c.kind === 'skeleton-warrior') ?? living[0];
  const hero = participantsOf(battle).find((c) => c.side === 'heroes');
  if (!enemy || !hero) throw new Error('No living enemy or hero in the battle');
  const spot = floorHexes(battle).find(
    (hex) => battleDistance(hex, positionOf(battle, hero)) === 2 && isFreeHex(battle, hex),
  );
  if (spot) moveParticipant(battle, enemy, spot);
  battle.order = [enemy.id, ...battle.order.filter((id) => id !== enemy.id)];
  battle.activeId = enemy.id;
  clearTurnState(battle, will);
}

function crowd(battle: BattleState, adjacent: number, far: number): void {
  const hero = participantsOf(battle).find((creature) => creature.side === 'heroes');
  if (!hero) throw new Error('No hero in the battle');
  const enemies = participantsOf(battle).filter((c) => c.side === 'enemies' && c.hp > 0);
  const floor = floorHexes(battle);
  const place = (enemy: (typeof enemies)[number], distance: number) => {
    const spot = floor.find(
      (hex) => battleDistance(hex, positionOf(battle, hero)) === distance && isFreeHex(battle, hex),
    );
    if (spot) moveParticipant(battle, enemy, spot);
  };
  enemies.slice(0, adjacent).forEach((enemy) => place(enemy, 1));
  enemies.slice(adjacent, adjacent + far).forEach((enemy) => place(enemy, 2));
}

function openGroundForCarrier(battle: BattleState): void {
  const carrier = participantsOf(battle).find(
    ({ side, hp, kind }) =>
      side === 'enemies' && hp > 0 && carriesUniqueDrops(lootTableOf(lootTableIdOfKind(kind))),
  );
  if (!carrier) return;
  const room = (hex: IHexCoordinates) =>
    hexNeighbours(hex).filter((near) => isFreeHex(battle, near)).length;
  const [spot] = floorHexes(battle)
    .filter((hex) => isFreeHex(battle, hex, carrier.id))
    .sort((a, b) => room(b) - room(a));
  if (spot) moveParticipant(battle, carrier, spot);
}

function finish(battle: BattleState, outcome: 'victory' | 'defeat'): void {
  const loser = outcome === 'victory' ? 'enemies' : 'heroes';
  for (const creature of participantsOf(battle)) if (creature.side === loser) setHp(creature, 0);
  battle.outcome = outcome;
  battle.phase = 'ended';
  if (outcome === 'victory' && battle.lootEnabled && !battle.collect) enterCollectPhase(battle);
}

export function applyBattleFixture(
  battle: BattleState,
  fixture: BattleFixture,
  now = 0,
): BattleState {
  switch (fixture.kind) {
    case 'crit-target':
      prepareCritTarget(battle);
      break;
    case 'shield-strike': {
      if (fixture.openDirections) {
        const hero = participantsOf(battle).find((creature) => creature.side === 'heroes')!;
        const center = floorHexes(battle).find(
          (hex) =>
            isFreeHex(battle, hex, hero.id) &&
            hexNeighbours(hex).every(
              (near) =>
                battleCellAt(battle, near) !== undefined &&
                !participantsOf(battle).some(
                  (creature) =>
                    creature.hp > 0 &&
                    creature.id !== hero.id &&
                    sameHex(positionOf(battle, creature), near),
                ),
            ),
        );
        if (!center) throw new Error('No six-side block fixture position');
        moveParticipant(battle, hero, center);
        const ring = hexNeighbours(center);
        for (const hex of ring) clearBattleCell(battle, hex);
      }
      giveEnemyTurn(battle, BATTLE_RULES.strike);
      const enemy = participantsOf(battle).find((creature) => creature.id === battle.activeId)!;
      const hero = participantsOf(battle).find((creature) => creature.side === 'heroes')!;
      const spot = floorHexes(battle).find(
        (hex) =>
          battleDistance(hex, positionOf(battle, hero)) === 1 && isFreeHex(battle, hex, enemy.id),
      );
      if (!spot) throw new Error('No adjacent shield attacker hex');
      moveParticipant(battle, enemy, spot);
      setHands(enemy, { right: { key: 'bone-blade', power: 2 }, left: null });
      const result = performAction(
        battle,
        enemy,
        { kind: 'strike', targetId: hero.id, hand: 'right' },
        now,
        BATTLE_RULES,
      );
      if (!Array.isArray(result) || !battle.reaction) throw new Error('No shield reaction');
      break;
    }
    case 'trophy-target': {
      const hero = participantsOf(battle).find((creature) => creature.side === 'heroes');
      const target = participantsOf(battle).find(
        (creature) => creature.side === 'enemies' && creature.hp > 0,
      );
      if (!hero || !target || battle.phase === 'ended') throw new Error('No living Trophy target');
      retainParticipants(battle, [hero.id, target.id]);
      const spot = floorHexes(battle).find(
        (hex) =>
          battleDistance(hex, positionOf(battle, hero)) === 1 && isFreeHex(battle, hex, target.id),
      );
      if (!spot) throw new Error('No adjacent Trophy target hex');
      moveParticipant(battle, target, spot);
      setHp(target, 1);
      setHands(target, { right: null, left: null });
      battle.order = [hero.id, target.id];
      giveHeroTurn(battle, BATTLE_RULES.willPerTurn);
      break;
    }
    case 'saw-task': {
      giveHeroTurn(battle, BATTLE_RULES.willPerTurn);
      const hero = participantsOf(battle).find((creature) => creature.side === 'heroes')!;
      issueTask(battle, 'saw', hero.id, now, BATTLE_RULES, { backHex: positionOf(battle, hero) });
      break;
    }
    case 'hero-turn':
      giveHeroTurn(battle, fixture.will);
      break;
    case 'enemy-turn':
      giveEnemyTurn(battle, fixture.will);
      break;
    case 'crowd':
      crowd(battle, fixture.adjacent, fixture.far);
      break;
    case 'hold-window':
      if (!battle.reaction) throw new Error('No block window is open');
      battle.reaction.deadlineMs += fixture.extraMs;
      break;
    case 'finish':
      finish(battle, fixture.outcome);
      break;
    case 'hero-base-crit':
      battle.critOverride = { heroBaseCrit: fixture.heroBaseCrit };
      break;
    case 'force-unique-drops':
      battle.uniqueDropOverride = { chanceBp: BASIS_POINTS };
      openGroundForCarrier(battle);
      break;
  }
  return battle;
}
