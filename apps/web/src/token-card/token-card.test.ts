import { expect, it, vi } from 'vitest';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import type * as Catalogue from '@hexoflat/engine/content/boards/board-catalogue';
import { FIXTURE_TOKEN_KEY } from '@hexoflat/engine/content/boards/token-type-fixtures';
import { contentKey } from '@hexoflat/engine/content/content-keys';
import { ENABLED_TOKEN_KINDS } from '@hexoflat/engine/world/enabled-token-kinds';
import { i18n } from '@/i18n';
import { tokenCardOf, type TokenCardTexts } from './token-card';
import { tokenLookOf } from './token-card-look';

vi.mock('@hexoflat/engine/content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithFixtureToken } =
    await import('@hexoflat/engine/content/boards/token-type-fixtures');
  const { 'stash-chest': stash, fireplace } = original.CONTENT;
  const content = {
    ...original.CONTENT,
    'stash-chest': { ...stash, construction: { integrity: 1000, isLocked: true } },
    fireplace: { ...fireplace, construction: { integrity: 0, isLocked: false } },
  };
  return { ...original, CONTENT: contentWithFixtureToken(content) };
});

vi.mock('@hexoflat/engine/content/boards/board-catalogue', async (importOriginal) => {
  const original = await importOriginal<typeof Catalogue>();
  const { withTokenTypeFixture } =
    await import('@hexoflat/engine/content/boards/token-type-fixtures');
  return { ...original, BOARD_CATALOGUE: withTokenTypeFixture(original.BOARD_CATALOGUE, original) };
});

const TEXTS: TokenCardTexts = {
  t: (key, params) => i18n.global.t(key, params ?? {}, { locale: 'en' }),
  te: (key) => i18n.global.te(key, 'en'),
};
const INTACT = { sealed: true, locked: false, broken: false, empty: false };

it.each([...ENABLED_TOKEN_KINDS])('REQ-HOVER-001 %s gives a card with a title', (kind) => {
  expect(tokenCardOf(kind, TEXTS).title).toMatch(/\S/);
});

it('REQ-HOVER-001 a door shows its icon, group, colour and seal', () => {
  expect(tokenCardOf('homeland-gate', TEXTS)).toMatchObject({
    icon: 'tower',
    kind: 'Structure',
    accent: '#d1a35f',
    ...INTACT,
  });
});

it('REQ-HOVER-001 REQ-RT-046 a boulder shows its icon, group, colour and no amount', () => {
  const card = tokenCardOf('boulder', TEXTS);

  expect(card).toMatchObject({
    icon: 'rock',
    kind: 'Resource',
    accent: '#8fc46a',
    sealed: false,
    stats: [],
  });
  expect(card).not.toHaveProperty('supply');
});

it('REQ-HOVER-001 an item shows its token type and takes the colour of its light', () => {
  const { tokenType, accent } = tokenCardOf('sword', TEXTS);

  expect(tokenType?.label).toBe('Idol');
  expect(accent).toBe(tokenType?.color);
});

it('REQ-HOVER-001 a chest with loot says where the loot goes', () => {
  expect(tokenCardOf('chest', TEXTS).note).toMatch(/Loot scatters/);
});

it.each([
  { kind: 'homeland-gate', seal: INTACT },
  { kind: 'stash-chest', seal: { ...INTACT, locked: true } },
  { kind: 'fireplace', seal: { ...INTACT, broken: true } },
  { kind: 'chest-open', seal: { ...INTACT, empty: true } },
])('REQ-HOVER-001 $kind shows the seal of its state', ({ kind, seal }) => {
  expect(tokenCardOf(kind, TEXTS)).toMatchObject(seal);
});

it('REQ-HOVER-002 a kind that only test data holds gives a card', () => {
  expect(tokenCardOf(FIXTURE_TOKEN_KEY, TEXTS)).toMatchObject({
    title: 'content.testHeavenGate.title',
    description: 'content.testHeavenGate.description',
    actions: [{ id: 'ENTER', label: 'Enter', will: 0 }],
  });
});

it('REQ-HOVER-002 a kind without an entry in the look table gets the default look', () => {
  const look = tokenLookOf(contentKey('hero'), EHexobjectGroup.HERO);

  expect(look).toEqual({ icon: null, accent: '#d1a35f' });
});

it.each([
  { kind: 'homeland-gate', will: 0 },
  { kind: 'camping-entrance', will: 0 },
  { kind: 'cave-entrance', will: 2 },
])('REQ-HOVER-003 $kind has ENTER for $will Will', ({ kind, will }) => {
  expect(tokenCardOf(kind, TEXTS).actions).toEqual([{ id: 'ENTER', label: 'Enter', will }]);
});

it.each(['tree', 'boulder'])('REQ-HOVER-003 %s has no action', (kind) => {
  expect(tokenCardOf(kind, TEXTS).actions).toEqual([]);
});
