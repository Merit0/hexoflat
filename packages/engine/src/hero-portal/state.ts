import { z } from 'zod';

export const HERO_PORTAL_LIFETIME_MS = 5 * 60 * 1000;

const endpoint = z.strictObject({ mapId: z.string().min(1), tokenId: z.string().min(1) });
export const returnPairSchema = z
  .strictObject({ origin: endpoint, camp: endpoint, expiresAt: z.number().int().positive() })
  .refine(
    ({ origin, camp }) => origin.mapId !== camp.mapId && origin.tokenId !== camp.tokenId,
    'HERO_PORTAL_ENDPOINTS_MUST_DIFFER',
  );
export type ReturnPair = z.infer<typeof returnPairSchema>;

export function endpointOn(pair: ReturnPair, mapId: string) {
  if (pair.origin.mapId === mapId) return pair.origin;
  if (pair.camp.mapId === mapId) return pair.camp;
  return null;
}
