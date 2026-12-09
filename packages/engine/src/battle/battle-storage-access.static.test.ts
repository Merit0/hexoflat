import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const RULE = 'hexoflat-battle/no-battle-storage-access';
const TEST_FILES = [
  'packages/engine/src/**/*.test.ts',
  'packages/engine/src/**/*test-setup.ts',
  'apps/api/src/**/*.spec.ts',
  'apps/web/src/**/*.test.ts',
  'apps/web/src/**/*.fixture.ts',
  'apps/web/src/test-support/**/*.ts',
];
const PROBE_FILE = 'packages/engine/src/battle/participants.characterization.test.ts';

function scanner(): ESLint {
  return new ESLint({ cwd: ROOT, cache: false, ruleFilter: ({ ruleId }) => ruleId === RULE });
}

function sites(results: ESLint.LintResult[]): string[] {
  return results.flatMap((result) =>
    result.messages.map(
      (message) =>
        `${result.filePath.slice(ROOT.length)}:${message.line} ${message.ruleId ?? message.message}`,
    ),
  );
}

const PROBE = `
import { battleWith, hero, skeleton } from './battle-test-setup';
import { startBattle } from './start-battle';
import { battleStateSchema, type BattleState } from './battle-state';
import { projectBattleForViewer } from './projection';
import { positionOf, participantsOf } from './participants';
const battle = battleWith([hero({ columnIndex: 9, rowIndex: 8 }), skeleton('s1', { columnIndex: 10, rowIndex: 8 })]);
const first = battle.creatures[0];
first.hp = 1;
const { pos } = first;
const built: BattleState = { ...battle, creatures: [] };
startBattle;
battleStateSchema;
const view = projectBattleForViewer(battle, 'heroes');
const allowed = [view.creatures[0].pos, positionOf(battle, participantsOf(battle)[0]), pos, built];
export { allowed };
`;

describe('REQ-BT-18 tests touch no battle storage and build battles only through the shared test entry', () => {
  it('REQ-BT-18 engine, API and web tests have no direct battle-storage access', async () => {
    const results = await scanner().lintFiles(TEST_FILES);
    expect(results.length).toBeGreaterThan(300);
    expect(sites(results)).toEqual([]);
  });

  it('REQ-BT-18 the scan finds reads, writes, destructuring, hand-built state and direct builders', async () => {
    const [result] = await scanner().lintText(PROBE, { filePath: `${ROOT}${PROBE_FILE}` });
    expect(
      result.messages.map((message) => `${message.line}:${message.message.split(':')[0]}`),
    ).toEqual([
      '8:Do not touch battle storage `creatures` in a test',
      '9:Do not touch battle storage `hp` in a test',
      '10:Do not touch battle storage `pos` in a test',
      '11:Do not build battle state in a test',
      '12:Do not build battle state in a test',
      '13:Do not build battle state in a test',
    ]);
  });
});
