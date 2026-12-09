import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ENGINE = fileURLToPath(new URL('../', import.meta.url));
const TEST_FILE = /\.(test|spec)\.ts$|-test-setup\.ts$/;
const FIELD = 'heroCoordinates';

const SEATING: Record<string, string> = {
  'world/battle-seat.ts battleHeroOf': 'T4c-8: battle seating',
};

const RETURN_READS: Record<string, string> = {
  'world/hero-presence.ts returnHexOf': 'where to return: the one accessor',
  'world/hero-presence.ts seatHero': 'T4c-8: battle seating',
  'world/hero-presence.ts placeHeroOn': 'where to return: a carried hero on a reopened board',
  'world/battle-seat.ts battleHeroOf': 'T4c-8: battle seating',
  'world/open-board.ts presenceCellOf': 'where to return: the arrival cell of an opened board',
  'world/travel.ts arrivalHex': 'where to return: a held delve level and the arrival fallback',
  'world/portal-world.ts enterPortalWorld': 'where to return: the hex behind a portal',
  'world/respawn-world.ts leaveLostLevel': 'where to return: the camp hex after a lost level',
  'world/server-world.ts deserializeWorld': 'where to return: read from the document',
  'world/board-world-document.ts readBoardWorld': 'where to return: read from the document',
  'world/static-board-document.ts loadStaticWorld': 'where to return: read from the document',
};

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

function seatCall(node: ts.Node): boolean {
  return ts.isCallExpression(node) && node.expression.getText() === 'seatHero';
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

describe('REQ-HERO-06 outside battle the engine never seats the hero at a command boundary', () => {
  it('REQ-HERO-06 seatHero is called only on the marked battle paths', () => {
    expect(scanned(seatCall).sort()).toEqual(Object.keys(SEATING).sort());
  });

  it('REQ-HERO-06 every battle seating site carries the T4c-8 marker', () => {
    for (const site of Object.keys(SEATING)) {
      const path = site.split(' ')[0];
      const text = PRODUCTION.find((file) => file.path === path)!.text;
      expect(text, site).toContain('// T4c-8: remove seating');
    }
  });

  it('REQ-HERO-06 heroCoordinates is read only as where to return or on a battle path', () => {
    expect(scanned(fieldRead).sort()).toEqual(Object.keys(RETURN_READS).sort());
  });

  it('REQ-HERO-06 the scan finds reads, destructuring and seating, not writes', () => {
    const probe = [
      'function a(world) { return world.heroCoordinates; }',
      'function b(world) { world.heroCoordinates = null; }',
      'function c(doc) { const { heroCoordinates } = doc; return heroCoordinates; }',
      'const d = (board) => seatHero(board, "h");',
    ].join('\n');
    expect(sitesOf('probe.ts', probe, fieldRead)).toEqual(['probe.ts a', 'probe.ts c']);
    expect(sitesOf('probe.ts', probe, seatCall)).toEqual(['probe.ts d']);
  });
});
