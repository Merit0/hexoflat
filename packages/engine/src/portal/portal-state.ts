import { z } from 'zod';
import { LOCATION_KEYS } from '../registry/location-key';

const coordinatesSchema = z.object({ columnIndex: z.number(), rowIndex: z.number() });

export const portalLinkSchema = z.object({
  originLocationKey: z.enum(LOCATION_KEYS),
  originMapId: z.string(),
  originHex: coordinatesSchema,
  originTokenId: z.string().min(1),
  campHex: coordinatesSchema.nullable(),
  campTokenId: z.string().min(1).nullable(),
});
export type PortalLink = z.infer<typeof portalLinkSchema>;

export function withoutPortalFrom(
  portal: PortalLink | null,
  mapIds: readonly string[],
): PortalLink | null {
  return portal && mapIds.includes(portal.originMapId) ? null : portal;
}
