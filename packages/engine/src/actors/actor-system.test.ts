import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { emptyInventoryState } from '../inventory/inventory-state';
import { getHexNeighbors } from '../utils/hex-utils';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { actInBattle } from '../battle/apply-battle';
import { NEXT, type BattleActorCommand } from '../battle/battle-turn-system';
import type { BattleState } from '../battle/battle-state';
import { isRejection } from '../battle/battle-rejection';
import { battleWith, giveTurn, hero, skeleton } from '../battle/battle-test-setup';
import { testGame } from '../world/game-boards-test-setup';
import { actInWorld, createServerWorld, type WorldRun } from '../world';
import { AI_ACTOR, CROUPIER_ACTOR, playerActor, type Actor } from './actor-command';

const ENGINE = fileURLToPath(new URL('../', import.meta.url));
const CENTRE = { columnIndex: 9, rowIndex: 8 };
const EAST = { columnIndex: 10, rowIndex: 8 };
const WEST = { columnIndex: 8, rowIndex: 8 };
const HERO = 'hero-1';

function battleIn(order: string[]): BattleState {
  return giveTurn(battleWith([hero(CENTRE), skeleton('s1', EAST)]), order);
}

function refusalOf(state: BattleState, command: BattleActorCommand): string | null {
  const before = JSON.stringify(state);
  const result = actInBattle(state, command);
  if (!isRejection(result)) return null;
  expect(JSON.stringify(state)).toBe(before);
  return result.rejected;
}

function worldRun(): WorldRun {
  return {
    world: createServerWorld('silesia', 'map-1', 'expedition-seed', HERO, NO_GEAR, testGame()),
    progress: emptyProgressState(HERO),
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now: 1_000,
  };
}

describe('REQ-SYS-01 the mode system decides whose turn it is', () => {
  it.each<[string, string[], Actor, BattleActorCommand['action']]>([
    ['the player in an enemy turn', ['s1', 'hero'], playerActor('hero'), { kind: 'end-turn' }],
    [
      'a player with no hero in the battle',
      ['hero', 's1'],
      playerActor('s1'),
      { kind: 'end-turn' },
    ],
    ['the AI on its own command in its turn', ['s1', 'hero'], AI_ACTOR, { kind: 'end-turn' }],
    ['the AI on its own command in a hero turn', ['hero', 's1'], AI_ACTOR, { kind: 'end-turn' }],
    ['the next signal in a hero turn', ['hero', 's1'], CROUPIER_ACTOR, NEXT],
    ['the next signal from the player', ['s1', 'hero'], playerActor('hero'), NEXT],
    [
      'the croupier with a player action',
      ['hero', 's1'],
      CROUPIER_ACTOR,
      { kind: 'move', hex: WEST },
    ],
  ])(
    'REQ-SYS-01 refuses %s with NOT_YOUR_TURN and changes nothing',
    (_name, order, actor, action) => {
      expect(refusalOf(battleIn(order), { actor, action, atMs: 0 })).toBe('NOT_YOUR_TURN');
    },
  );

  it('REQ-SYS-01 checks the turn before the action: a wrong move out of turn is NOT_YOUR_TURN', () => {
    const command = { actor: playerActor('hero'), action: { kind: 'move', hex: EAST }, atMs: 0 };
    expect(refusalOf(battleIn(['s1', 'hero']), command as BattleActorCommand)).toBe(
      'NOT_YOUR_TURN',
    );
    expect(refusalOf(battleIn(['hero', 's1']), command as BattleActorCommand)).toBe('HEX_BLOCKED');
  });

  it('REQ-SYS-01 the AI acts only after the next signal of the croupier', () => {
    const battle = battleIn(['hero', 's1']);
    const ended = actInBattle(battle, {
      actor: playerActor('hero'),
      action: { kind: 'end-turn' },
      atMs: 0,
    });
    if (isRejection(ended)) throw new Error(ended.rejected);
    expect(ended.map((event) => event.type)).toEqual(['TURN_ENDED', 'TURN_STARTED']);
    expect(battle.activeId).toBe('s1');
    expect(battle.pending).toEqual([]);
    const next = actInBattle(battle, { actor: CROUPIER_ACTOR, action: NEXT, atMs: 0 });
    if (isRejection(next)) throw new Error(next.rejected);
    expect(next.some((event) => event.type === 'STRIKE_DEALT')).toBe(true);
    expect(battle.pending).toHaveLength(1);
  });

  it('REQ-SYS-01 battle turns follow the initiative order', () => {
    const battle = battleIn(['hero', 's1']);
    battle.order = ['s1', 'hero'];
    battle.turnIndex = 1;
    const ended = actInBattle(battle, {
      actor: playerActor('hero'),
      action: { kind: 'end-turn' },
      atMs: 0,
    });
    if (isRejection(ended)) throw new Error(ended.rejected);
    expect(battle.round).toBe(2);
    expect(battle.activeId).toBe('s1');
  });

  it.each<[string, Actor]>([
    ['another player', playerActor('hero-2')],
    ['the AI', AI_ACTOR],
    ['the croupier', CROUPIER_ACTOR],
  ])('REQ-SYS-01 the world has one player actor: %s is refused NOT_YOUR_TURN', (_name, actor) => {
    const run = worldRun();
    const target = getHexNeighbors(run.world.heroCoordinates!)[0];
    expect(actInWorld(run, { actor, action: { kind: 'step', target } })).toMatchObject({
      ok: false,
      code: 'NOT_YOUR_TURN',
    });
  });

  it('REQ-SYS-01 the world turn is closed while a battle is open', () => {
    const run = worldRun();
    run.world.battle = battleIn(['hero', 's1']);
    const target = getHexNeighbors(run.world.heroCoordinates!)[0];
    expect(
      actInWorld(run, { actor: playerActor(HERO), action: { kind: 'step', target } }),
    ).toMatchObject({ ok: false, code: 'BATTLE_OPEN' });
  });
});

const COMMAND_PATH = [
  'actors/actor-command.ts',
  'battle/apply-battle.ts',
  'battle/battle-turn-system.ts',
  'battle/perform-action.ts',
  'battle/initiative.ts',
  'battle/reaction.ts',
  'battle/turn.ts',
  'battle/defend.ts',
  'battle/ai/ai-common.ts',
  'battle/ai/archer-enemy.ts',
  'battle/ai/melee-ai.ts',
  'battle/ai/enemy-ai.ts',
  'world/battle-world.ts',
];

const RUN_COPIES: Record<string, string> = {
  'world/battle-world.ts battleWorld': 'copy of the aggregates the run hands in, never given back',
};

function enclosingName(node: ts.Node): string {
  for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
    if (ts.isFunctionDeclaration(at) && at.name) return at.name.getText();
  }
  return '<module>';
}

function cloneSites(path: string, text: string): string[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const sites: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText();
      if (callee === 'structuredClone' || callee === 'JSON.parse' || callee.endsWith('cloneDeep'))
        sites.push(`${path} ${enclosingName(node)}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return sites;
}

describe('REQ-SYS-02 a command validates before it changes anything', () => {
  it('REQ-SYS-02 no state is cloned in the battle command path', () => {
    const sites = COMMAND_PATH.flatMap((path) =>
      cloneSites(path, readFileSync(`${ENGINE}${path}`, 'utf8')),
    );
    expect([...new Set(sites)].sort()).toEqual(Object.keys(RUN_COPIES).sort());
  });

  it('REQ-SYS-02 the scan finds a clone and names its function', () => {
    const probe = [
      'function a(s) { return structuredClone(s); }',
      'function b(s) { return JSON.parse(JSON.stringify(s)); }',
      'function c(s) { return { ...s }; }',
    ].join('\n');
    expect(cloneSites('probe.ts', probe)).toEqual(['probe.ts a', 'probe.ts b']);
  });
});
