import { describe, expect, it } from 'vitest';
import { locationDropContext } from '../registry/location-drop-context';
import { createSeededRandom } from '../utils/random-seeded';
import { applyBattleCommand } from './apply-battle';
import type { BattleAction } from './battle-commands';
import { BATTLE_RULES } from './battle-content';
import type { BattleState } from './battle-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { parseCoordinateKey } from '../boards/board-cell-map';
import { normalizeTokenIds } from '../boards/token-ids-test-setup';
import { battlefieldSeed, generateBattlefield } from './battlefield';
import { deployBattle } from './battlefield-setup';
import {
  BATTLE_CENTRE,
  battleCentreOffset,
  battleDistance,
  hexNeighbours,
} from './hex-battle-geom';
import { fieldBoulders, fieldLooks, hero, TEST_TOKEN_SECRET } from './battle-test-setup';
import { projectBattleForViewer } from './projection';
import { battleBoardMapId } from './battle-field';
import { fieldOf, participantsOf, hpOf, positionOf, shieldsOf } from './participants';
import { testBattleStart } from './battle-entry-test-setup';

const SEEDS = ['char-0', 'char-1', 'char-2', 'char-3', 'char-4'];
const SQUADS = [
  ['skeleton-warrior', 'skeleton-warrior'],
  ['skeleton-archer', 'skeleton-archer'],
  ['skeleton-king', 'skeleton-warrior', 'skeleton-warrior'],
  ['skeleton-king', 'skeleton-warrior', 'skeleton-archer'],
  ['skeleton-warrior', 'skeleton-archer', 'skeleton-warrior'],
];
const DIRECTIONS = [
  { x: -1, y: 0 },
  { x: 0.6, y: 0.8 },
  { x: 1, y: 0 },
  { x: -0.6, y: -0.8 },
  { x: 0, y: 1 },
];
const MAX_COMMANDS = 400;
const FRAME_KEY = /^\d+:\d+$/;

function relative(hex: IHexCoordinates): string {
  const offset = battleCentreOffset(hex);
  return `<${offset.q}|${offset.r}>`;
}

function relativeKey(key: string): string {
  return FRAME_KEY.test(key) ? relative(parseCoordinateKey(key)) : key;
}

function isHex(value: object): value is IHexCoordinates {
  return 'columnIndex' in value && 'rowIndex' in value && Object.keys(value).length === 2;
}

function coordinateFree(value: unknown): unknown {
  if (typeof value === 'string') return relativeKey(value);
  if (Array.isArray(value)) return value.map(coordinateFree);
  if (value && typeof value === 'object') {
    if (isHex(value)) return relative(value);
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [relativeKey(key), coordinateFree(inner)]),
    );
  }
  return value;
}

type Rng = () => number;
const pick = <T>(items: T[], rng: Rng): T => items[Math.floor(rng() * items.length)];

function reachable(battle: BattleState, from: IHexCoordinates): IHexCoordinates[] {
  return Object.keys(fieldOf(battle).cells)
    .map(parseCoordinateKey)
    .filter((hex) => {
      const distance = battleDistance(from, hex);
      return distance > 0 && distance <= 3;
    });
}

function scriptedAction(battle: BattleState, heroId: string, rng: Rng): BattleAction {
  const me = participantsOf(battle).find((c) => c.id === heroId)!;
  const foes = participantsOf(battle).filter((c) => c.side === 'enemies' && hpOf(c) > 0);
  const view = projectBattleForViewer(battle, 'heroes');
  const roll = rng();
  if (battle.task) return { kind: 'answer-task', option: Math.floor(rng() * 4) };
  if (battle.reaction?.stage === 'aim') {
    const ring = view.pending.find((s) => s.attackerId === battle.activeId)?.ring ?? [];
    return ring.length ? { kind: 'aim', hex: pick(ring, rng) } : { kind: 'reaction-timeout' };
  }
  if (battle.reaction?.stage === 'block') {
    const ring = view.pending[0]?.ring ?? [];
    if (roll < 0.5 && ring.length) return { kind: 'place-shield', hex: pick(ring, rng) };
    if (roll < 0.6) return { kind: 'take-hit' };
    return { kind: 'reaction-timeout' };
  }
  const adjacent = foes.filter(
    (foe) => battleDistance(positionOf(battle, foe), positionOf(battle, me)) === 1,
  );
  if (adjacent.length && roll < 0.25) return { kind: 'push', targetId: pick(adjacent, rng).id };
  if (adjacent.length && roll < 0.7)
    return {
      kind: 'strike',
      targetId: pick(adjacent, rng).id,
      hand: pick(['right', 'left'] as const, rng),
    };
  if (roll < 0.45)
    return { kind: 'move', hex: pick(reachable(battle, positionOf(battle, me)), rng) };
  if (roll < 0.65) return { kind: 'move', hex: pick(hexNeighbours(positionOf(battle, me)), rng) };
  if (roll < 0.72 && foes.length)
    return { kind: 'strike', targetId: pick(foes, rng).id, hand: 'right' };
  if (roll < 0.76) return { kind: 'undo-step' };
  return { kind: 'end-turn' };
}

function playScripted(seed: string, index: number) {
  const rng = createSeededRandom({ seed: `script-${seed}`, counter: 0 });
  const field = generateBattlefield(
    'crypt',
    battlefieldSeed(seed, 0),
    battleBoardMapId(battlefieldSeed(seed, 0)),
  );
  const { setup, zones } = deployBattle({
    battleId: `battle-${seed}`,
    field,
    heroes: [
      hero(BATTLE_CENTRE, { id: 'hero-a', hp: 9, maxHp: 9 }),
      hero(BATTLE_CENTRE, { id: 'hero-b', hp: 9, maxHp: 9 }),
    ],
    members: SQUADS[index],
    direction: DIRECTIONS[index],
    ambush: index % 2 === 1,
  });
  let battle = testBattleStart({ ...setup, tokenSecret: TEST_TOKEN_SECRET }, BATTLE_RULES).battle;
  battle.dropContext = locationDropContext('cave');
  const opening = { order: battle.order, draws: battle.draws, activeId: battle.activeId };
  const steps: unknown[] = [];
  for (let i = 0, atMs = 0; i < MAX_COMMANDS && battle.phase !== 'ended'; i++, atMs += 400) {
    const active = participantsOf(battle).find((c) => c.id === battle.activeId)!;
    const heroActs = active.side === 'heroes' || battle.reaction?.defenderId === active.id;
    const owner = battle.task
      ? participantsOf(battle).find((c) => c.id === battle.task!.creatureId)!
      : active;
    const command = heroActs
      ? {
          kind: 'hero' as const,
          heroId: owner.id,
          atMs,
          action: scriptedAction(battle, owner.id, rng),
        }
      : { kind: 'run-enemy-turn' as const, atMs };
    const result = applyBattleCommand(battle, { type: 'BATTLE', payload: command });
    battle = result.battle ?? battle;
    steps.push({
      command,
      events: result.events.map((e) => ({ type: e.type, payload: e.payload })),
      positions: participantsOf(battle).map((c) => [c.id, hpOf(c), positionOf(battle, c)]),
      boulders: fieldBoulders(fieldOf(battle)),
    });
  }
  return coordinateFree({
    layout: {
      board: Object.entries(fieldLooks(field.field))
        .map(([key, terrain]) => `${relativeKey(key)}=${terrain}`)
        .sort(),
      boulders: fieldBoulders(field.field),
    },
    zones,
    deploy: setup.creatures.map((c) => [c.id, c.pos]),
    opening,
    steps,
    outcome: battle.outcome ?? 'unfinished',
    final: { board: Object.keys(fieldOf(battle).cells).length, placed: shieldsOf(battle) },
  });
}

describe('REQ-BT-05 battle on frame coordinates keeps the same battles', () => {
  it.skip.each(SEEDS.map((seed, index) => [seed, index] as const))(
    'REQ-BT-05 seed %s plays the same coordinate-free battle',
    (seed, index) => {
      expect(
        JSON.stringify(normalizeTokenIds(playScripted(seed, index)), null, 1),
      ).toMatchSnapshot();
    },
  );

  it.skip('REQ-BT-05 the scripted battles cover moves, pushes, saws, archers and initiative', () => {
    const types = new Set<string>();
    for (const [index, seed] of SEEDS.entries()) {
      const played = playScripted(seed, index) as { steps: { events: { type: string }[] }[] };
      for (const step of played.steps) for (const event of step.events) types.add(event.type);
    }
    expect([...types].sort()).toMatchSnapshot();
  });
});
