import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ENGINE = fileURLToPath(new URL('../', import.meta.url));
const TEST_FILE = /\.(test|spec)\.ts$|-test-setup\.ts$/;
const FIELD = 'returnHex';

const RETURN_READS: Record<string, string> = {
  'world/hero-presence.ts returnHexOf': 'where to return: the one accessor',
  'world/open-board.ts withHeroPresent': 'where to return: the arrival cell of an opened board',
  'world/token-layout.ts withTokensLaidOut': 'where to return: moved off a drawn token',
  'world/hero-placement.ts restingArrivalHex':
    'where to return: a held delve level and the arrival fallback',
  'world/board-world-document.ts writeBoardWorld': 'where to return: written to the document',
  'world/board-world-document.ts readBoardWorld': 'where to return: read from the document',
  'world/static-board-document.ts serializeWorldDocument':
    'where to return: written to the document',
  'world/static-board-document.ts loadStaticWorld': 'where to return: read from the document',
};
const HERO_MOVES = [
  'world/change-board.ts changeBoard',
  'world/hero-presence.ts putHero',
  'world/open-board.ts withHeroPresent',
  'world/world-commands.ts actPlayer',
  'world/world-commands.ts arriveAt',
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

function isWriteTarget(node: ts.PropertyAccessExpression): boolean {
  const { parent } = node;
  return (
    ts.isBinaryExpression(parent) &&
    parent.left === node &&
    parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
  );
}

function fieldRead(node: ts.Node): boolean {
  if (ts.isPropertyAccessExpression(node)) return node.name.text === FIELD && !isWriteTarget(node);
  return (
    ts.isBindingElement(node) &&
    ts.isObjectBindingPattern(node.parent) &&
    (node.propertyName ?? node.name).getText() === FIELD
  );
}

function heroMove(node: ts.Node): boolean {
  if (!ts.isCallExpression(node)) return false;
  return /(^|\.)(moveHero|placeHero)$/.test(node.expression.getText());
}

function sitesOf(path: string, text: string, found: (node: ts.Node) => boolean): string[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const sites: string[] = [];
  const visit = (node: ts.Node): void => {
    if (found(node)) sites.push(`${path} ${enclosingName(node)}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return sites;
}

const scanned = (found: (node: ts.Node) => boolean) => [
  ...new Set(PRODUCTION.flatMap(({ path, text }) => sitesOf(path, text, found))),
];

describe('REQ-HERO-06 the place of the hero is read from the hero token', () => {
  it('REQ-HERO-06 the return hex is read only as where to return', () => {
    expect(scanned(fieldRead).sort()).toEqual(Object.keys(RETURN_READS).sort());
  });

  it('REQ-HERO-06 the hero moves only when a board opens, on a step and on a crossing', () => {
    expect(scanned(heroMove).sort()).toEqual(HERO_MOVES);
  });

  it('REQ-HERO-06 the scan finds reads, destructuring and moves, not writes', () => {
    const probe = [
      'function a(world) { return world.returnHex; }',
      'function b(world) { world.returnHex = null; }',
      'function c(doc) { const { returnHex } = doc; return returnHex; }',
      'const d = (board) => moveHero(board, hero, at);',
      'const e = (croupier) => croupier.placeHero(board, at, "h");',
    ].join('\n');
    expect(sitesOf('probe.ts', probe, fieldRead)).toEqual(['probe.ts a', 'probe.ts c']);
    expect(sitesOf('probe.ts', probe, heroMove)).toEqual(['probe.ts d', 'probe.ts e']);
  });
});
