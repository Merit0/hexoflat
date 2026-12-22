import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ENGINE = fileURLToPath(new URL('../', import.meta.url));
const TEST_FILE = /\.(test|spec)\.ts$|-test-setup\.ts$|world-test-support\.ts$|world-fixtures\.ts$/;

const TOKEN_FIELDS = new Set(['hexobject', 'hiddenObject', 'container', 'id']);
const STATE_FIELDS = new Set([...TOKEN_FIELDS, 'scouted', 'guards', 'isLocked', 'attempts']);
const FACTORY_OVERRIDES = 'overrides';

const STATE_WRITERS: Record<string, string> = {
  'world/croupier.ts Object.assign(target, next)': 'changeTokenState, the one state writer',
  'squads/squad-instance.ts Object.assign(squad.creature, instance)':
    'an unplaced token being built',
  'factory/hex-object-factory.ts obj.container = containerStateSchema.parse(overrides.container)':
    'an unplaced token being built',
  'factory/hex-object-factory.ts obj.creature.guards = overrides.guards':
    'an unplaced token being built',
  'factory/hex-object-factory.ts obj.construction.isLocked = overrides.isLocked':
    'an unplaced token being built',
  'world/hydrate-token.ts built.construction.isLocked = savedLock(':
    'an unplaced token being built',
  'map/models/hex-map-model.ts this.id = spec.id': 'not a token',
  'quests/trail.ts stats.attempts = attempt + 1': 'not a token',
  "models/user-model.ts this.id = ''": 'not a token',
  'models/user-model.ts this.id = id': 'not a token',
};

const PLACEMENT_WRITERS = [
  'map/models/token-registry.ts placement.put',
  'map/models/token-registry.ts placement.remove',
  'map/models/token-registry.ts target.put',
  'map/models/token-registry.ts this.take',
  'world/croupier.ts registry.put',
  'world/croupier.ts registryOf.take',
  'world/croupier.ts super.put',
  'world/croupier.ts super.take',
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith('.ts') && !TEST_FILE.test(path) ? [path] : [];
  });
}

const PRODUCTION = sourceFiles(ENGINE).map((path) => ({
  path: relative(ENGINE, path).split('\\').join('/'),
  text: readFileSync(path, 'utf8'),
}));

function isAssignment(node: ts.Node): node is ts.BinaryExpression {
  return (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  );
}

function stateWrite(node: ts.Node): string | null {
  if (isAssignment(node)) {
    const target = node.left;
    if (
      ts.isPropertyAccessExpression(target) &&
      STATE_FIELDS.has(target.name.text) &&
      target.expression.getText() !== FACTORY_OVERRIDES
    )
      return node.getText().split('\n')[0];
  }
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.getText() === 'Object.assign'
  )
    return node.getText().split('\n')[0];
  return null;
}

function placementWrite(node: ts.Node): string | null {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return null;
  const { expression, name } = node.expression;
  const owner = expression.getText().replace(/^.*[.]|\(.*$/g, '');
  const writes =
    (owner === 'placement' && /^(put|remove)$/.test(name.text)) ||
    (/^(registry|registryOf|tokens|target|super|TokenRegistry|required)$/.test(owner) &&
      /^(put|take)$/.test(name.text)) ||
    (owner === 'this' && name.text === 'take');
  return writes
    ? `${/^(required|TokenRegistry)$/.test(owner) ? 'registry' : owner}.${name.text}`
    : null;
}

function scan(path: string, text: string, found: (node: ts.Node) => string | null): string[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const hits: string[] = [];
  const visit = (node: ts.Node): void => {
    const hit = found(node);
    if (hit) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      hits.push(`${path}:${line + 1} ${hit}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

function textOf(path: string): string {
  const file = PRODUCTION.find((entry) => entry.path === path);
  if (!file) throw new Error(`site file ${path} is gone`);
  return file.text;
}

describe('REQ-CMD-05 only the croupier writes a token position', () => {
  it('REQ-CMD-05 production writes the registry and Placement only from the croupier', () => {
    const writers = PRODUCTION.flatMap(({ path, text }) =>
      scan(path, text, placementWrite).map((hit) => `${path} ${hit.slice(hit.indexOf(' ') + 1)}`),
    );
    expect([...new Set(writers)].sort()).toEqual(PLACEMENT_WRITERS);
  });

  it('REQ-CMD-05 the scan finds a write past the croupier', () => {
    const probe = [
      'game.tokens.put(token, place);',
      'TokenRegistry.required(map).take(id);',
      'placement.put(id, place);',
      'placement.placeOf(id);',
      'cells.put(id);',
    ].join('\n');
    expect(scan('probe.ts', probe, placementWrite)).toEqual([
      'probe.ts:1 tokens.put',
      'probe.ts:2 registry.take',
      'probe.ts:3 placement.put',
    ]);
  });
});

it('REQ-TOK-01 / REQ-CMD-03 cells expose neither token facade properties nor accessors', () => {
  const path = 'map/models/hex-tile-model.ts';
  const source = ts.createSourceFile(path, textOf(path), ts.ScriptTarget.Latest, true);
  const facades: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isGetAccessorDeclaration(node) ||
        ts.isSetAccessorDeclaration(node) ||
        ts.isPropertySignature(node) ||
        ts.isPropertyDeclaration(node)) &&
      ts.isIdentifier(node.name) &&
      (node.name.text === 'hexobject' || node.name.text === 'hiddenObject')
    )
      facades.push(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  expect(facades).toEqual([]);
});

describe('REQ-CMD-07 a placed token changes only through the croupier', () => {
  it('REQ-CMD-07 every token state write in production is a listed writer', () => {
    const found = PRODUCTION.flatMap(({ path, text }) =>
      scan(path, text, stateWrite).map((hit) => `${path} ${hit.slice(hit.indexOf(' ') + 1)}`),
    );
    expect(found.map((hit) => hit.replace(/;$/, '')).sort()).toEqual(
      Object.keys(STATE_WRITERS).sort(),
    );
  });

  it('REQ-CMD-07 the scan finds token state writes', () => {
    const probe = [
      'squad.creature.scouted = true;',
      'door.construction.isLocked = false;',
      'squad.creature.attempts += 1;',
      'squad.creature.guards = id;',
      'Object.assign(live, saved);',
      'overrides.guards = id;',
      'tile.isRevealed = true;',
    ].join('\n');
    expect(scan('probe.ts', probe, stateWrite).map((hit) => hit.split(' ')[0])).toEqual([
      'probe.ts:1',
      'probe.ts:2',
      'probe.ts:3',
      'probe.ts:4',
      'probe.ts:5',
    ]);
  });
});
