import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ENGINE = fileURLToPath(new URL('../', import.meta.url));
const STORAGE = new Set(['pos', 'hp', 'maxHp', 'creatures', 'tokens', 'at']);

const PARTICIPANT_FILES = [
  'squads/squad-battle.ts',
  'squads/engagement.ts',
  'squads/squad-actions.ts',
  'battle/battlefield-setup.ts',
  'battle/start-battle.ts',
  'battle/movement.ts',
  'battle/strike.ts',
  'battle/displacement.ts',
  'battle/hazard.ts',
  'battle/heal-on-block.ts',
  'battle/items.ts',
  'battle/threat.ts',
  'battle/battle-catalogue.ts',
  'battle/battle-sim.ts',
  'battle/battle-fuzz-helpers.ts',
  'battle/battle-board.ts',
];

const TURN_FILES = [
  'battle/initiative.ts',
  'battle/perform-action.ts',
  'battle/reaction.ts',
  'battle/ai/ai-common.ts',
  'battle/ai/archer-enemy.ts',
  'battle/ai/melee-ai.ts',
  'battle/ai/enemy-ai.ts',
  'battle/turn.ts',
  'battle/apply-battle.ts',
  'battle/defend.ts',
  'battle/battle-turn-system.ts',
];

const TURN_STORAGE = new Set([...STORAGE, 'placedShields']);

const TURN_SNAPSHOTS: Record<string, string> = {
  'battle/reaction.ts restoreAttacker placedShields':
    'the attacker turn saved when the window opened',
};

const CONTENT_READS: Record<string, string> = {
  'battle/battle-catalogue.ts enemyCreature hp': 'hearts of the creature content entry',
  'battle/threat.ts memberProfile hp': 'hearts of the creature content entry',
};

function enclosingName(node: ts.Node): string {
  for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
    if ((ts.isFunctionDeclaration(at) || ts.isMethodDeclaration(at)) && at.name)
      return at.name.getText();
    if (
      (ts.isArrowFunction(at) || ts.isFunctionExpression(at)) &&
      ts.isVariableDeclaration(at.parent)
    )
      return at.parent.name.getText();
  }
  return '<module>';
}

function storageName(node: ts.Node, names: ReadonlySet<string>): string | null {
  if (ts.isPropertyAccessExpression(node)) {
    const name = node.name.text;
    const called = ts.isCallExpression(node.parent) && node.parent.expression === node;
    return names.has(name) && !(name === 'at' && called) ? name : null;
  }
  if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression))
    return names.has(node.argumentExpression.text) ? node.argumentExpression.text : null;
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
    const name = (node.propertyName ?? node.name).getText();
    return names.has(name) ? name : null;
  }
  return null;
}

function storageSites(path: string, text: string, names: ReadonlySet<string> = STORAGE): string[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const sites: string[] = [];
  const visit = (node: ts.Node): void => {
    const name = storageName(node, names);
    if (name) sites.push(`${path} ${enclosingName(node)} ${name}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return sites;
}

describe('REQ-BT-16 battle files touch participants and field tokens only through participants.ts', () => {
  it('REQ-BT-16 the listed files read no position, hearts, participant list or field token directly', () => {
    const sites = PARTICIPANT_FILES.flatMap((path) =>
      storageSites(path, readFileSync(`${ENGINE}${path}`, 'utf8')),
    );
    expect([...new Set(sites)].sort()).toEqual(Object.keys(CONTENT_READS).sort());
  });

  it('REQ-BT-16 the scan finds reads, writes, element access and destructuring', () => {
    const probe = [
      'function a(c) { return c.pos; }',
      'function b(c) { c.hp = 0; }',
      'function c(s) { const { creatures } = s; return creatures; }',
      'function d(s) { return s.field.tokens; }',
      'function e(t) { t.at = null; }',
      'function f(c) { return c["maxHp"]; }',
      'function g(list) { return list.at(0); }',
      'function h(p) { return positionOf(p); }',
    ].join('\n');
    expect(storageSites('probe.ts', probe)).toEqual([
      'probe.ts a pos',
      'probe.ts b hp',
      'probe.ts c creatures',
      'probe.ts d tokens',
      'probe.ts e at',
      'probe.ts f maxHp',
    ]);
  });
});

function engineFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}${entry.name}`;
    if (entry.isDirectory()) return engineFiles(`${path}/`);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

function positionCalls(path: string, text: string): string[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const calls: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'positionOf'
    )
      calls.push(`${path} ${enclosingName(node)} ${node.arguments.length}`);
    if (ts.isIdentifier(node) && node.text === 'positionOf' && ts.isCallExpression(node.parent)) {
      const passed = node.parent.arguments.some((argument) => argument === node);
      if (passed) calls.push(`${path} ${enclosingName(node)} passed`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return calls;
}

describe('REQ-BT-16 turn files touch participants and shields only through participants.ts', () => {
  it('REQ-BT-16 the turn files read no position, hearts, participant list or placed shield directly', () => {
    const sites = TURN_FILES.flatMap((path) =>
      storageSites(path, readFileSync(`${ENGINE}${path}`, 'utf8'), TURN_STORAGE),
    );
    expect([...new Set(sites)].sort()).toEqual(Object.keys(TURN_SNAPSHOTS).sort());
  });

  it('REQ-BT-16 no participant answers where it stands: every position is asked of the store', () => {
    const calls = [...PARTICIPANT_FILES, ...TURN_FILES].flatMap((path) =>
      positionCalls(path, readFileSync(`${ENGINE}${path}`, 'utf8')),
    );
    expect(calls.length).toBeGreaterThan(30);
    expect(calls.filter((call) => !call.endsWith(' 2'))).toEqual([]);
  });

  it('REQ-BT-16 shields are set only in participants.ts', () => {
    const writes = engineFiles(ENGINE).flatMap((path) => {
      const text = readFileSync(path, 'utf8');
      return /placedShields\s*(=[^=]|\.(push|splice|pop|shift|unshift)\()/.test(text) ? [path] : [];
    });
    expect(writes.map((path) => path.slice(ENGINE.length))).toEqual(['battle/participants.ts']);
    expect(readFileSync(`${ENGINE}battle/participants.ts`, 'utf8')).toMatch(
      /export function setShields\(/,
    );
  });

  it('REQ-BT-16 the position scan counts one-argument and passed positionOf', () => {
    const probe = [
      'function a(c) { return positionOf(c); }',
      'function b(s, c) { return positionOf(s, c); }',
      'function d(list) { return list.map(positionOf); }',
    ].join('\n');
    expect(positionCalls('probe.ts', probe)).toEqual([
      'probe.ts a 1',
      'probe.ts b 2',
      'probe.ts d passed',
    ]);
  });
});
