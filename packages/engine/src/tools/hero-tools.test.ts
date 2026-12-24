import { describe, expect, it } from 'vitest';
import { boundaryErrors } from '../boards/board-core-test-setup';
import { ENABLED_TOOL_KINDS, ownsToken, toolsOf } from './hero-tools';

const TOOLS_FILE = 'tools/hero-tools.ts';

describe('the tool list of an actor', () => {
  it('REQ-TOOL-01 holds one hand per hand slot, in slot order, with different ids', () => {
    expect(toolsOf('hero-1', ENABLED_TOOL_KINDS)).toEqual([
      { id: 'hero-1:hand:weapon', kind: 'hand', slot: 'weapon' },
      { id: 'hero-1:hand:shield', kind: 'hand', slot: 'shield' },
    ]);
  });

  it('REQ-TOOL-01 the actor owns both its hands and no hand of another actor', () => {
    const owned = (id: string) => ownsToken('hero-1', { id, hexobjectKey: 'hand' });
    expect(toolsOf('hero-1', ENABLED_TOOL_KINDS).map(({ id }) => owned(id))).toEqual([true, true]);
    expect(toolsOf('hero-2', ENABLED_TOOL_KINDS).map(({ id }) => owned(id))).toEqual([
      false,
      false,
    ]);
    expect(owned('hero-1:hand')).toBe(false);
  });

  it('REQ-TOOL-02 is empty when no kind is enabled', () => {
    expect(toolsOf('hero-1', [])).toEqual([]);
  });
});

describe('REQ-TOOL-05 the tools module imports no other game code', () => {
  it.each([
    ['board', '../boards/board-queries'],
    ['world', '../world/hero-presence'],
    ['inventory', '../inventory/inventory-state'],
    ['battle', '../squads/engagement'],
    ['action', '../enums/hex-action-type'],
  ])('REQ-TOOL-05 rejects %s code', async (_area, name) => {
    expect(await boundaryErrors(TOOLS_FILE, `export * from '${name}';`)).toEqual([
      'import-x/no-restricted-paths',
    ]);
  });

  it.each([
    [
      'type-only import',
      'import-x/no-restricted-paths',
      "import type { HeroBoard } from '../world/hero-presence';",
    ],
    [
      'dynamic import()',
      'no-restricted-syntax',
      "export const load = () => import('../world/hero-presence');",
    ],
    [
      'import() type',
      'no-restricted-syntax',
      "export type Hero = import('../world/hero-presence').HeroBoard;",
    ],
    ['package name', 'no-restricted-imports', "export * from '@hexoflat/engine';"],
    [
      'built package file',
      'no-restricted-imports',
      "export * from '../../dist/world/hero-presence';",
    ],
  ])('REQ-TOOL-05 rejects a %s', async (_form, rule, code) => {
    expect(await boundaryErrors(TOOLS_FILE, code)).toContain(rule);
  });

  it('REQ-TOOL-05 accepts its own module', async () => {
    expect(await boundaryErrors(TOOLS_FILE, "export * from './hero-tools';")).toEqual([]);
  });
});
