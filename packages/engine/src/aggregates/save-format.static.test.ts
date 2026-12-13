import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';

const RETIRED_PATHS = new Set([
  'upcasters',
  'upcastAggregate',
  'upcastInventoryTokens',
  'upcastTokenIdentities',
  'upcastDelves',
  'upcastGenerationFog',
  'upcastGenerationKeys',
  'UNVERSIONED_SNAPSHOT_SCHEMA',
  'ensureRngSeed',
]);

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.ts$/.test(entry.name) && !/\.(test|spec|d)\.ts$/.test(entry.name) ? [path] : [];
  });
}

const RETIRED_READERS = new Set([
  'preprocess',
  'upcast-vocabulary',
  'upcastDimensionVocabulary',
  'upcastJournalEvents',
  'upcastDropContext',
  'upcastTokenDimension',
  'upcastTokenSprite',
  'upcastTokenSprites',
  'upcastUniqueInstance',
  'upcastUniqueInstances',
  'upcastTokensIn',
  'upcastQuestOffer',
  'chestDropSchema',
  'dropRetiredSessions',
  'migrateLegacySkills',
  'fromLegacyEngagement',
  'hexobjectFromLegacyEncounter',
  'legacySquadKey',
  'restoreQuestEntrances',
  'upcastWorldContent',
  'withBattleSecret',
  'adoptDelveTokenIds',
  'stampPlacedTokenIds',
  'pinDelveGeneration',
  'upcastSavedRecipeFog',
  'upcastSavedRecipeKeys',
  'upcastSavedBoardParams',
]);

it('REQ-SAVE-14 / REQ-SAVE-25 production code contains no retired save readers or unversioned restore paths', () => {
  const roots = [
    new URL('../', import.meta.url),
    new URL('../../../../apps/api/src/', import.meta.url),
    new URL('../../../../apps/web/src/', import.meta.url),
  ];
  const violations: string[] = [];
  for (const root of roots) {
    for (const path of sourceFiles(fileURLToPath(root))) {
      const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest);
      function visit(node: ts.Node) {
        if (
          (ts.isIdentifier(node) || ts.isStringLiteral(node)) &&
          (RETIRED_PATHS.has(node.text) || RETIRED_READERS.has(node.text))
        ) {
          const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
          violations.push(`${path}:${line + 1} ${node.text}`);
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
  }
  expect(violations).toEqual([]);
});
