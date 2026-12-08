import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BATTLEFIELD_CRYPT_MODEL } from '../../content/boards/models/battlefield-crypt';
import { DELVE_CAVE_MODEL } from '../../content/boards/models/delve-cave';
import { TREASURE_SEEKER_MAP_MODEL } from '../../content/boards/models/treasure-seeker-map';
import type { BoardRecipeInput, StageName } from '../../content/boards/recipe-schema';
import { DELVE_PROFILES } from '../../content/delves';
import type { EntryPuzzle } from '../../content/delves/delve-profile-schema';
import { delveProfileProblems } from '../../content/delves/validate-delves';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { prepareBoardRecipe } from './prepare-board-recipe';
import { runBoardPipeline } from './run-board-pipeline';
import { testGame } from '../../world/game-boards-test-setup';

const SOURCE_ROOT = new URL('../../', import.meta.url);
const KEY_VALUES: readonly string[] = Object.values(HEXOBJECT_KEYS);

function sourceFiles(folder: string, pick: (name: string) => boolean): string[] {
  return readdirSync(new URL(folder, SOURCE_ROOT))
    .filter((name) => name.endsWith('.ts') && !name.includes('.test.') && pick(name))
    .map((name) => `${folder}${name}`);
}

function keyLiterals(path: string): string[] {
  const source = readFileSync(new URL(path, SOURCE_ROOT), 'utf8');
  return [
    ...(source.includes('HEXOBJECT_KEYS') ? ['HEXOBJECT_KEYS'] : []),
    ...KEY_VALUES.filter((key) => source.includes(`'${key}'`)).map((key) => `'${key}'`),
  ];
}

const JUSTIFIED: Record<string, string[]> = {
  'boards/pipeline/pieces/drawing.ts': ['HEXOBJECT_KEYS'],
  'boards/pipeline/pieces/rules.ts': ["'mountain'"],
};

describe('REQ-GEN-KEY-01: token keys live in board data, not in piece or delve world code', () => {
  it('pieces, delve world files and the secret path name no token key outside the justified list', () => {
    const files = [
      ...sourceFiles('boards/pipeline/pieces/', () => true),
      ...sourceFiles('world/', (name) => name.startsWith('delve-') && !name.includes('test-setup')),
      'delves/secret-path.ts',
      'delves/delve-level-keys.ts',
    ];
    const found = Object.fromEntries(
      files
        .map((path): [string, string[]] => [path, keyLiterals(path)])
        .filter(([, keys]) => keys.length > 0),
    );
    expect(found).toEqual(JUSTIFIED);
  });
});

function withoutField(
  recipe: BoardRecipeInput,
  stage: StageName,
  index: number,
  field: string,
): BoardRecipeInput {
  const copy = structuredClone(recipe);
  delete (copy.stages[stage]![index] as Record<string, unknown>)[field];
  return copy;
}

const COVERED = {
  ...BATTLEFIELD_CRYPT_MODEL,
  stages: { ...BATTLEFIELD_CRYPT_MODEL.stages, objects: [{ kind: 'battle-cover', cover: [2, 4] }] },
} satisfies BoardRecipeInput;

describe('REQ-GEN-KEY-03: a recipe or profile without a required key field fails content load', () => {
  it.each([
    [DELVE_CAVE_MODEL, 'bounds', 0, 'wall', 'hexobject'],
    [DELVE_CAVE_MODEL, 'gates', 1, 'descent', 'hexobject'],
    [DELVE_CAVE_MODEL, 'objects', 1, 'delve-treasure', 'chest'],
    [BATTLEFIELD_CRYPT_MODEL, 'checks', 0, 'tactical-budget', 'blocking'],
    [TREASURE_SEEKER_MAP_MODEL, 'bounds', 0, 'seeker-border', 'pattern'],
    [TREASURE_SEEKER_MAP_MODEL, 'gates', 0, 'seeker-camp', 'hexobject'],
  ] as const)('%#: %s %s piece %i (%s) without %s', (model, stage, index, kind, field) => {
    const recipe = withoutField(model, stage, index, field);
    expect(() => prepareBoardRecipe(recipe)).toThrow(
      new RegExp(
        `recipe "${model.id}": ${stage} piece "${kind}" at index ${index}:[\\s\\S]*"${field}"`,
      ),
    );
  });

  it('a battle-cover piece without its two objects is refused by name', () => {
    expect(() => prepareBoardRecipe(COVERED)).toThrow(
      /recipe "battlefield-crypt": objects piece "battle-cover" at index 0:[\s\S]*"objects"/,
    );
  });

  it('a delve profile without the secret path failure enemy is refused by name', () => {
    const entryPuzzle: Partial<EntryPuzzle> = { ...DELVE_PROFILES[0].entryPuzzle };
    delete entryPuzzle.failureEnemy;
    const problems = delveProfileProblems({ ...DELVE_PROFILES[0], entryPuzzle });
    expect(problems).toEqual([expect.stringMatching(/"entryPuzzle"[\s\S]*"failureEnemy"/)]);
  });

  it('a delve treasure board built without the profile roster is refused by name', () => {
    expect(() =>
      runBoardPipeline(DELVE_CAVE_MODEL, {
        boardId: DELVE_CAVE_MODEL.id,
        seed: 'no-roster',
        game: testGame(),
      }),
    ).toThrow('OBJECTS:delve-treasure needs params.delveRoster');
  });
});
