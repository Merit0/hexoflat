import { z } from 'zod';

export const HERO_PORTAL_LIFETIME_MS = 5 * 60 * 1000;

const endpoint = z.strictObject({ mapId: z.string().min(1), tokenId: z.string().min(1) });
export const heroPortalSchema = z
  .strictObject({ origin: endpoint, camp: endpoint, expiresAt: z.number().int().positive() })
  .refine(
    ({ origin, camp }) => origin.mapId !== camp.mapId && origin.tokenId !== camp.tokenId,
    'HERO_PORTAL_ENDPOINTS_MUST_DIFFER',
  );
export type HeroPortal = z.infer<typeof heroPortalSchema>;

export function endpointOn(heroPortal: HeroPortal, mapId: string) {
  if (heroPortal.origin.mapId === mapId) return heroPortal.origin;
  if (heroPortal.camp.mapId === mapId) return heroPortal.camp;
  return null;
}

export function leadsToCamp(
  heroPortal: HeroPortal,
  portalId: string | undefined,
  destinationId: string,
): boolean {
  return portalId === heroPortal.origin.tokenId && destinationId === heroPortal.camp.mapId;
}
