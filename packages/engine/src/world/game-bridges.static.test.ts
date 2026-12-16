import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const ROOTS = ['packages/engine/src', 'apps/web/src', 'apps/api/src'];
const TEST_FILE =
  /\.(test|spec)\.ts$|-test-setup\.ts$|[\\/]test-support[\\/]|[\\/]content[\\/]loot-economy-setup\.ts$|world-test-support\.ts$/;
const BRIDGE = /game\?: GameBoards|game: GameBoards = new GameBoards\(\)|\?\? new GameBoards\(\)/g;

const BRIDGES: Record<string, number> = {};
const NEW_GAME = /new GameBoards\(/;
const GAME_OWNERS = [
  'apps/api/src/world/world-documents.ts',
  'apps/web/src/composables/use-board-model-draft.ts',
  'apps/web/src/services/dev/board-model-save-handler.ts',
  'apps/web/src/services/player/world-sync.ts',
  'apps/web/src/stores/static-board-editor-store.ts',
  'packages/engine/src/battle/battlefield.ts',
  'packages/engine/src/boards/static-board-state.ts',
  'packages/engine/src/content/boards/validate-board-content.ts',
  'packages/engine/src/content/delves/validate-delve-recipes.ts',
  'packages/engine/src/delves/delve-retreat-budget.ts',
  'packages/engine/src/delves/simulate-delves.ts',
  'packages/engine/src/world/game-boards-test-setup.ts',
  'packages/engine/src/world/static-board-document.ts',
];

type GameArgument = { at: number; option?: boolean };

const NEEDS_GAME: Record<string, GameArgument> = {
  applyTileDiffs: { at: 2 },
  buildStaticBoard: { at: 2 },
  createDelveWorld: { at: 3 },
  deserializeState: { at: 2 },
  deserializeWorld: { at: 2 },
  deserializeClientWorld: { at: 2 },
  rebuildOutdatedDrawing: { at: 3 },
  HexMapBuilder: { at: 0 },
  deserializeWorldDocument: { at: 1, option: true },
  openBoard: { at: 1, option: true },
  runBoardPipeline: { at: 1, option: true },
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === 'node_modules' ? [] : sourceFiles(path);
    return /\.(ts|vue)$/.test(entry) ? [path] : [];
  });
}

const ALL = ROOTS.flatMap((root) => sourceFiles(join(REPO, root))).map((path) => ({
  path: relative(REPO, path).split('\\').join('/'),
  text: readFileSync(path, 'utf8'),
}));
const PRODUCTION = ALL.filter(({ path }) => !TEST_FILE.test(path));

function scriptOf(path: string, text: string): string {
  if (!path.endsWith('.vue')) return text;
  return [...text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
    .map(([, body]) => body)
    .join('\n');
}

function calleeName(node: ts.CallExpression | ts.NewExpression): string | null {
  const callee = node.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return null;
}

function hasGameOption(argument: ts.Expression | undefined): boolean {
  if (!argument || !ts.isObjectLiteralExpression(argument)) return false;
  return argument.properties.some(
    (property) =>
      (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) &&
      ts.isIdentifier(property.name) &&
      property.name.text === 'game',
  );
}

function isCatalogueCreate(node: ts.CallExpression | ts.NewExpression, name: string): boolean {
  const [first] = node.arguments ?? [];
  return (
    name === 'create' &&
    !!first &&
    ts.isObjectLiteralExpression(first) &&
    first.properties.some((property) => property.name?.getText() === 'boardId')
  );
}

function passesGame(node: ts.CallExpression | ts.NewExpression, name: string): boolean | null {
  const args = node.arguments ?? ts.factory.createNodeArray<ts.Expression>();
  if (isCatalogueCreate(node, name)) return hasGameOption(args[0]);
  if (!Object.hasOwn(NEEDS_GAME, name)) return null;
  const needs = NEEDS_GAME[name];
  if (name === 'HexMapBuilder' && !ts.isNewExpression(node)) return null;
  if (needs.option) return hasGameOption(args[needs.at]);
  const argument = args[needs.at];
  return !!argument && !(ts.isIdentifier(argument) && argument.text === 'undefined');
}

function missingGames(path: string, text: string): string[] {
  const source = ts.createSourceFile(path, scriptOf(path, text), ts.ScriptTarget.Latest, true);
  const missing: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const name = calleeName(node);
      if (name && passesGame(node, name) === false) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart());
        missing.push(`${path}:${line + 1} ${name}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return missing;
}

describe('REQ-REG-10 production code passes its game explicitly', () => {
  it('REQ-REG-11 createServerWorld belongs to test preparation only', () => {
    expect(
      PRODUCTION.filter(({ text }) => /\bcreateServerWorld\b/.test(text)).map(({ path }) => path),
    ).toEqual([]);
  });

  it.skip('REQ-REG-10 every production call of a board builder or reader names its game', () => {
    expect(PRODUCTION.flatMap(({ path, text }) => missingGames(path, text))).toEqual([]);
  });

  it('REQ-REG-08 no production code defaults its game', () => {
    const bridges = Object.fromEntries(
      PRODUCTION.flatMap(({ path, text }) => {
        const count = text.match(BRIDGE)?.length ?? 0;
        return count ? [[path, count]] : [];
      }),
    );
    expect(bridges).toEqual(BRIDGES);
  });

  it.skip('REQ-REG-08 a game is made only in its owner modules, tests take testGame()', () => {
    const makers = ALL.filter(
      ({ path, text }) => !path.endsWith('.static.test.ts') && NEW_GAME.test(text),
    )
      .map(({ path }) => path)
      .sort();
    expect(makers).toEqual(GAME_OWNERS);
  });

  it.skip('REQ-REG-10 the scan finds a call that leaves its game out', () => {
    const text = [
      'deserializeWorld(raw, now);',
      'runBoardPipeline(recipe, { boardId, seed });',
      'definition.create({ boardId, seed });',
      'applyTileDiffs(map, diffs);',
      'openBoard(battleSource);',
      'deserializeClientWorld(raw, now);',
    ].join('\n');
    expect(missingGames('probe.ts', text)).toEqual([
      'probe.ts:1 deserializeWorld',
      'probe.ts:2 runBoardPipeline',
      'probe.ts:3 create',
      'probe.ts:5 openBoard',
      'probe.ts:6 deserializeClientWorld',
    ]);
  });
});
