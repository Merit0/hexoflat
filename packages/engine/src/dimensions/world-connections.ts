import type { BoardRole } from '../content/boards/board-catalogue';
import { boardRoleOf, type LocationKey } from '../registry/location-key';

const PORTAL_ROLES: readonly BoardRole[] = ['surface', 'delve'];

/** The Heaven-owned portal connects existing locations to the Earth camp. */
export function returnPortalConnects(from: LocationKey): boolean {
  const role = boardRoleOf(from);
  return role !== null && PORTAL_ROLES.includes(role);
}
