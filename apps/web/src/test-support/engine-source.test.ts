import { describe, expect, it } from 'vitest';

describe('REQ-GEN-FOG-04 web unit tests read a fresh engine', () => {
  it('resolves an engine subpath to packages/engine/src, never to dist', async () => {
    const { default: url } = await import('@hexoflat/engine/world/client-projection?url');
    expect(url).toMatch(/packages\/engine\/src\/world\/client-projection\.ts$/);
  });

  it('resolves the engine entry to packages/engine/src', async () => {
    const { default: url } = await import('@hexoflat/engine?url');
    expect(url).toMatch(/packages\/engine\/src\/index\.ts$/);
  });
});
