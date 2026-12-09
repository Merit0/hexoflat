import { readFileSync } from 'node:fs';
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

function storageName(node: ts.Node): string | null {
  if (ts.isPropertyAccessExpression(node)) {
    const name = node.name.text;
    const called = ts.isCallExpression(node.parent) && node.parent.expression === node;
    return STORAGE.has(name) && !(name === 'at' && called) ? name : null;
  }
  if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression))
    return STORAGE.has(node.argumentExpression.text) ? node.argumentExpression.text : null;
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
    const name = (node.propertyName ?? node.name).getText();
    return STORAGE.has(name) ? name : null;
  }
  return null;
}

function storageSites(path: string, text: string): string[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const sites: string[] = [];
  const visit = (node: ts.Node): void => {
    const name = storageName(node);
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
