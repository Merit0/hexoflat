import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import ts from 'typescript';

const ENGINE = fileURLToPath(new URL('../', import.meta.url));
const REPO = join(ENGINE, '../../..');
const BOUNDARY_RULES = new Set([
  'import-x/no-restricted-paths',
  'no-restricted-imports',
  'no-restricted-syntax',
]);

const eslint = new ESLint({ cwd: REPO, ruleFilter: ({ ruleId }) => BOUNDARY_RULES.has(ruleId) });

export async function boundaryErrors(file: string, code: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(code, { filePath: join(ENGINE, file) });
  return result.messages.map(({ ruleId }) => ruleId);
}

function moduleNamesIn(file: string): string[] {
  const text = readFileSync(join(ENGINE, file), 'utf8');
  return ts.preProcessFile(text).importedFiles.map(({ fileName }) => fileName);
}

function resolvedFrom(file: string, name: string): string {
  if (!name.startsWith('.')) return name;
  return relative(ENGINE, join(ENGINE, dirname(file), `${name}.ts`))
    .split('\\')
    .join('/');
}

export function importGraphFrom(entries: readonly string[]): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  const queue = [...entries];
  for (const file of queue) {
    if (graph.has(file)) continue;
    const imports = moduleNamesIn(file).map((name) => resolvedFrom(file, name));
    graph.set(file, imports);
    queue.push(...imports.filter((name) => name.endsWith('.ts')));
  }
  return graph;
}
