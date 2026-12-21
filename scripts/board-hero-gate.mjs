import { spawnSync } from 'node:child_process';
import gate from './board-hero-gate.json' with { type: 'json' };

if (process.argv[2] === 'e2e') {
  console.log(gate.e2e.join('|'));
} else {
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
