import { z } from 'zod';
import { DEFAULT_HERO_ORIGIN, heroOriginSchema } from '@hexoflat/engine/dimensions/hero-origin';

export const HeroDataSchema = z.strictObject({
  origin: heroOriginSchema.default(DEFAULT_HERO_ORIGIN),
});
export type HeroData = z.infer<typeof HeroDataSchema>;

const StoredHeroDataSchema = HeroDataSchema.strip();

export type HeroDataErrorCode = 'HERO_DATA_UNKNOWN_FIELD' | 'HERO_DATA_INVALID';

export class HeroDataError extends Error {
  constructor(
    readonly code: HeroDataErrorCode,
    readonly detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

function invalid(error: z.ZodError): HeroDataError {
  const unknown = error.issues.flatMap((issue) =>
    issue.code === 'unrecognized_keys' ? issue.keys : [],
  );
  return unknown.length > 0
    ? new HeroDataError('HERO_DATA_UNKNOWN_FIELD', unknown.join(', '))
    : new HeroDataError('HERO_DATA_INVALID', z.prettifyError(error));
}

export function readHeroData(stored: unknown): { data: HeroData; unknownKeys: string[] } {
  const parsed = StoredHeroDataSchema.safeParse(stored);
  if (!parsed.success) throw invalid(parsed.error);
  const unknownKeys = Object.keys(stored as object).filter(
    (key) => !Object.hasOwn(HeroDataSchema.shape, key),
  );
  return { data: parsed.data, unknownKeys };
}

export function checkedHeroData(data: unknown): HeroData {
  const parsed = HeroDataSchema.safeParse(data);
  if (!parsed.success) throw invalid(parsed.error);
  return parsed.data;
}
