import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ENGINE = fileURLToPath(new URL('../', import.meta.url));
const LAYER = 'world/token-commands.ts';
const TEST_FILE = /\.(test|spec)\.ts$|-test-setup\.ts$|world-test-support\.ts$|world-fixtures\.ts$/;

const SITES: Record<string, string> = {
  'boards/hex-map-assembly.ts': 'layout',
  'map/models/hex-map-model.ts': 'restore and regrowth at load',
  'boards/token-ids.ts': 'layout ids',
  'chests/create-chest-containers.ts': 'chest containers',
  'chests/world-container-space.ts': 'loot',
  'loot/place-loot.ts': 'loot plan',
  'features/resource-features/spawn-resource-feature.ts': 'regrowth',
  'registry/action-finishers-registry.ts': 'harvest',
  'effects/registry.ts': 'effects',
  'effects/apply-effects.ts': 'effects',
};

const TOKEN_FIELDS = new Set(['hexobject', 'hiddenObject', 'container', 'id']);
const FACTORY_OVERRIDES = 'overrides';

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

function directWrite(node: ts.Node): string | null {
  if (isAssignment(node)) {
    const target = node.left;
    if (
      ts.isPropertyAccessExpression(target) &&
      TOKEN_FIELDS.has(target.name.text) &&
      target.expression.getText() !== FACTORY_OVERRIDES
    )
      return `.${target.name.text} =`;
    if (ts.isElementAccessExpression(target)) return '[…] =';
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const { expression, name } = node.expression;
    if (ts.isIdentifier(expression) && expression.text === 'Object' && name.text === 'assign')
      return 'Object.assign';
  }
  return null;
}

function holdsToken(node: ts.Node): boolean {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'holdToken'
  );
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

describe('REQ-CMD-05 the token sites write only through the command layer', () => {
  it('REQ-CMD-05 no site file writes a token or its cell slot directly', () => {
    expect(Object.keys(SITES).flatMap((path) => scan(path, textOf(path), directWrite))).toEqual([]);
  });

  it('REQ-CMD-05 every site file that changes tokens calls the layer', () => {
    const silent = Object.keys(SITES).filter(
      (path) =>
        path !== 'loot/place-loot.ts' &&
        !/from '(\.\.\/)+world\/token-commands'|from '\.\/token-commands'/.test(textOf(path)),
    );
    expect(silent).toEqual([]);
  });

  it('REQ-CMD-05 only the layer holds a token on a cell', () => {
    const callers = PRODUCTION.flatMap(({ path, text }) =>
      scan(path, text, (node) => (holdsToken(node) ? 'holdToken' : null)),
    ).map((hit) => hit.split(':')[0]);
    expect([...new Set(callers)]).toEqual([LAYER]);
  });

  it('REQ-CMD-05 the scan finds direct token writes', () => {
    const probe = [
      'tile.hexobject = token;',
      'tile.hiddenObject = null;',
      'object.container = container;',
      'tile[slot] = object;',
      'Object.assign(tile, change);',
      'tile.isRevealed = true;',
      'overrides.container = saved.container;',
    ].join('\n');
    expect(scan('probe.ts', probe, directWrite)).toEqual([
      'probe.ts:1 .hexobject =',
      'probe.ts:2 .hiddenObject =',
      'probe.ts:3 .container =',
      'probe.ts:4 […] =',
      'probe.ts:5 Object.assign',
    ]);
  });
});
