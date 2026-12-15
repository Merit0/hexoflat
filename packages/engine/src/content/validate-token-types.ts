import { HEXOBJECT_KEYS, HEXOBJECT_KEY_PATTERN } from '../registry/hexobjects-registry';
import { CONTENT } from './content-map';
import { ContentDefinitionSchema, type TContentEntry } from './content-schema';

export const TOKEN_TITLE_PREFIX = 'content.';

export const SPRITELESS_TOKEN_KEYS: readonly string[] = [HEXOBJECT_KEYS.GRAVE];

export const LITERAL_TITLE_TOKEN_KEYS: readonly string[] = [
  'tree',
  'rock',
  'mountain',
  'coins',
  'health-bottle',
  'energy-bottle',
  'mana-bottle',
  'return-scroll',
  'axe',
  'pickaxe',
  'hand',
  'camping-entrance',
  'cave-entrance',
  'cave-exit',
  'homeland-gate',
  'fireplace',
  'healing-spring',
  'wood-and-leaves',
  'chest',
  'chest-open',
  'stash-chest',
  'stone-wall',
  'grave',
  'return-portal',
  'sword',
  'shield',
];

export type TokenTypeFailureCode =
  | 'TOKEN_KEY_PATTERN'
  | 'TOKEN_KEY_MISMATCH'
  | 'TOKEN_CODE_KEY_MISSING'
  | 'TOKEN_SCHEMA'
  | 'TOKEN_SPRITE_MISSING'
  | 'TOKEN_NAME_NOT_I18N';

export interface TokenTypeFailure {
  code: TokenTypeFailureCode;
  key: string;
  message: string;
}

type TokenEntries = Readonly<Record<string, TContentEntry>>;

function entryFailures(key: string, entry: TContentEntry): TokenTypeFailure[] {
  const failures: TokenTypeFailure[] = [];
  const fail = (code: TokenTypeFailureCode, message: string) =>
    failures.push({ code, key, message });

  if (!HEXOBJECT_KEY_PATTERN.test(key)) fail('TOKEN_KEY_PATTERN', 'the key is not kebab-case');
  if (entry.hexobjectKey !== key)
    fail('TOKEN_KEY_MISMATCH', `the entry names itself "${entry.hexobjectKey}"`);
  const parsed = ContentDefinitionSchema.safeParse(entry);
  if (!parsed.success) fail('TOKEN_SCHEMA', parsed.error.message);
  if (!entry.spritePath && !SPRITELESS_TOKEN_KEYS.includes(key))
    fail('TOKEN_SPRITE_MISSING', 'the token type has no spritePath');
  if (!entry.title.startsWith(TOKEN_TITLE_PREFIX) && !LITERAL_TITLE_TOKEN_KEYS.includes(key))
    fail('TOKEN_NAME_NOT_I18N', `the title "${entry.title}" is not an i18n key`);
  return failures;
}

export function tokenTypeFailures(content: TokenEntries = CONTENT): TokenTypeFailure[] {
  const missing = Object.values(HEXOBJECT_KEYS)
    .filter((key) => !Object.hasOwn(content, key))
    .map((key) => ({
      code: 'TOKEN_CODE_KEY_MISSING' as const,
      key,
      message: 'code names this key but content has no entry',
    }));
  const entries = Object.entries(content).flatMap(([key, entry]) => entryFailures(key, entry));
  return [...missing, ...entries];
}

export function formatTokenTypeFailure({ code, key, message }: TokenTypeFailure): string {
  return `${code}: [${key}] ${message}`;
}
