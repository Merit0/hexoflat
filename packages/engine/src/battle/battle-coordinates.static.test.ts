import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const ROOTS = ['packages/engine/src', 'apps/web/src', 'apps/api/src', 'apps/playwright/src'];
const BATTLE_CODE =
  /battle|squads[\\/]squad-battle|grave|loot-economy-setup|use-active-map-context|e2e[\\/]test-api/i;
const TEST_FILE = /\.(test|spec)\.ts$|-test-setup\.ts$|[\\/]test-support[\\/]/;
const OLD_BATTLE_TYPE = /\bBattleHex\b|\baxialSchema\b|\bbattleHexToOffset\b/;
const AXIAL = /\.q\b|\bq:|\bAxial\b|offsetToAxial|axialToOffset|axialToPixel/;

const JUSTIFIED: Record<string, string> = {
  'packages/engine/src/battle/hex-battle-geom.ts':
    'the geometry: steps, directions, and the stable key that keeps tie order and grave ids',
  'packages/engine/src/battle/legacy-battle-coordinates.ts': 'the one reader of saved battles',
  'packages/engine/src/battle/battlefield-setup.ts':
    'the approach direction from world cells and the pixel direction from the battle centre',
  'packages/engine/src/battle/grave-container-space.ts':
    'containers are axial, as for world chests, so the grave is converted at the boundary',
  'packages/engine/src/battle/grave-contents.ts': 'the axial grave container',
  'packages/engine/src/content/loot-economy-setup.ts': 'the axial grave container of the measure',
  'packages/engine/src/boards/pipeline/pieces/battlefield.ts':
    'the board generator measures rings on the recipe frame (battle field type, T4b-2)',
  'apps/web/src/render/battle/grave-flights.ts': 'CONTAINER_OPENED carries axial hexes',
  'apps/web/src/render/battle/battle-animation-plan.ts': 'CONTAINER_OPENED carries axial hexes',
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === 'node_modules' ? [] : sourceFiles(path);
    return /\.(ts|vue)$/.test(entry) && !TEST_FILE.test(path) ? [path] : [];
  });
}

const battleFiles = ROOTS.flatMap((root) => sourceFiles(join(REPO, root)))
  .map((path) => ({
    path: relative(REPO, path).split('\\').join('/'),
    text: readFileSync(path, 'utf8'),
  }))
  .filter(({ path }) => BATTLE_CODE.test(path));

describe('REQ-BT-06 battle code uses the board frame coordinates', () => {
  it('REQ-BT-06 no game code names the old axial battle hex', () => {
    const old = ROOTS.flatMap((root) => sourceFiles(join(REPO, root)))
      .filter((path) => OLD_BATTLE_TYPE.test(readFileSync(path, 'utf8')))
      .map((path) => relative(REPO, path));
    expect(old).toEqual([]);
  });

  it('REQ-BT-06 only the justified battle files use axial coordinates', () => {
    const axial = battleFiles
      .filter(({ text }) => AXIAL.test(text))
      .map(({ path }) => path)
      .sort();
    expect(axial).toEqual(Object.keys(JUSTIFIED).sort());
  });
});
