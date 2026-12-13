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
  'portal/apply-portal.ts': 'portal opening',
  'portal/portal-placement.ts': 'camp portal',
  'map/object-placement.ts': 'map object',
  'squads/squad-actions.ts': 'scouted',
  'squads/squad-battle.ts': 'battle result',
  'world/tile-diff.ts': 'restore from a diff',
};

const TOKEN_FIELDS = new Set(['hexobject', 'hiddenObject', 'container', 'id']);
const STATE_FIELDS = new Set([...TOKEN_FIELDS, 'scouted', 'guards', 'isLocked', 'attempts']);
const FACTORY_OVERRIDES = 'overrides';

const OUTSIDE_THE_LAYER: Record<string, string> = {
  'boards/static-board-state.ts Object.assign(fields, next)': '5b: the saved document',
  'boards/static-board-state.ts tile.hexobject = null': '5b: the saved document',
  'world/delve-token-ids.ts object.creature.guards = rename(object.creature.guards)':
    'L0: old delve save without nextTokenSerial (server-world.ts deserialize)',
  'inventory/upcast-token-identities.ts cell.token.id = id': 'L0: old inventory upcaster',
  'squads/squad-migration.ts Object.assign(squad.creature, instance)':
    'an unplaced token being built; L0 for the legacy encounter reader',
  'factory/hex-object-factory.ts obj.container = containerStateSchema.parse(overrides.container)':
    'an unplaced token being built',
  'factory/hex-object-factory.ts obj.creature.guards = overrides.guards':
    'an unplaced token being built',
  'factory/hex-object-factory.ts obj.construction.isLocked = overrides.isLocked':
    'an unplaced token being built',
  'map/models/hex-map-model.ts built.construction.isLocked = savedLock(':
    'an unplaced token being built',
  'quests/quest-chest-space.ts chest.container = emptiedContainer(outcome.container)':
    'T5: Seeker run state, not a board token',
  'quests/seeker-actions.ts run.chest.container = container':
    'T5: Seeker run state, not a board token',
  'quests/trail.ts stats.attempts = attempt + 1': 'not a token',
  "models/user-model.ts this.id = ''": 'not a token',
  'models/user-model.ts this.id = id': 'not a token',
};
const OUTSIDE_THE_SCAN = new Set([LAYER, 'content/loot-economy-setup.ts']);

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

describe('REQ-CMD-07 no world or delve code writes a token outside the layer', () => {
  const found = PRODUCTION.filter(({ path }) => !OUTSIDE_THE_SCAN.has(path)).flatMap(
    ({ path, text }) =>
      scan(path, text, stateWrite).map((hit) => `${path} ${hit.slice(hit.indexOf(' ') + 1)}`),
  );

  it('REQ-CMD-07 every token write outside the layer is a listed exception', () => {
    expect(found.filter((hit) => !(hit in OUTSIDE_THE_LAYER))).toEqual([]);
  });

  it('REQ-CMD-07 every listed exception is still in the code', () => {
    expect(Object.keys(OUTSIDE_THE_LAYER).filter((hit) => !found.includes(hit))).toEqual([]);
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

describe('REQ-BT-17 battle settlement uses token commands', () => {
  it('REQ-BT-17 closeBattle has no restore operation or direct token-state write', () => {
    const path = 'squads/squad-battle.ts';
    const source = ts.createSourceFile(path, textOf(path), ts.ScriptTarget.Latest, true);
    const close = source.statements.find(
      (node): node is ts.FunctionDeclaration =>
        ts.isFunctionDeclaration(node) && node.name?.text === 'closeBattle',
    );
    expect(close).toBeDefined();
    expect(
      scan(path, close!.getText(), (node) => {
        if (ts.isCallExpression(node) && node.expression.getText() === 'restoreToken')
          return node.getText();
        return directWrite(node) ?? stateWrite(node);
      }),
    ).toEqual([]);
  });
});
