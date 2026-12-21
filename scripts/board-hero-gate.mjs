import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import gate from './board-hero-gate.json' with { type: 'json' };

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function packageDirs() {
  const dirs = new Map();
  for (const group of ['apps', 'packages']) {
    for (const entry of readdirSync(join(root, group), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const manifest = join(root, group, entry.name, 'package.json');
      if (!existsSync(manifest)) continue;
      dirs.set(JSON.parse(readFileSync(manifest, 'utf8')).name, join(root, group, entry.name));
    }
  }
  return dirs;
}

function missingGateFiles() {
  const dirs = packageDirs();
  const missing = [];
  for (const [packageName, files] of Object.entries(gate.unit)) {
    const dir = dirs.get(packageName);
    if (!dir) {
      missing.push(`${packageName}: unknown workspace package`);
      continue;
    }
    for (const file of files) {
      if (!existsSync(join(dir, file))) missing.push(`${packageName}: ${file}`);
    }
  }
  return missing;
}

if (process.argv[2] === 'e2e') {
  console.log(gate.e2e.join('|'));
} else {
  const missing = missingGateFiles();
  if (missing.length > 0) {
    console.error(
      `Board-hero gate — ${missing.length} listed test file(s) not found. Update scripts/board-hero-gate.json:\n${missing.join('\n')}`,
    );
    process.exit(1);
  }
  for (const [packageName, files] of Object.entries(gate.unit)) {
    console.log(`Board-hero gate — ${packageName} (${files.length} files)\n${files.join('\n')}`);
    const result = spawnSync(
      'pnpm',
      ['--filter', packageName, 'test', '--maxWorkers=2', ...files],
      { stdio: 'inherit', env: { ...process.env, CI: '1' } },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
}
