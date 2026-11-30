import { readFileSync } from 'node:fs';
import { parseDelveAccessSource } from '@hexoflat/engine/delves/delve-access';
import { e2eFixturesEnabled } from './e2e-fixtures';

const draft = new URL(
  '../../../../packages/engine/src/content/delves/delve-access.content.ts',
  import.meta.url,
);

export function readDevDelveAccess() {
  if (!e2eFixturesEnabled()) return undefined;
  try {
    return parseDelveAccessSource(readFileSync(draft, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}
