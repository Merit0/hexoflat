import type { BoardRole } from '../content/boards/board-catalogue';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { boardRoleOf, type LocationKey } from '../registry/location-key';

const GATES: readonly { from: BoardRole; to: BoardRole; key: THexobjectKey }[] = [
  { from: 'camp', to: 'surface', key: HEXOBJECT_KEYS.HOMELAND_GATE },
  { from: 'surface', to: 'camp', key: HEXOBJECT_KEYS.CAMPING_ENTRANCE },
  { from: 'surface', to: 'delve', key: HEXOBJECT_KEYS.CAVE_ENTRANCE },
  { from: 'delve', to: 'surface', key: HEXOBJECT_KEYS.CAVE_EXIT },
  { from: 'delve', to: 'surface', key: HEXOBJECT_KEYS.DELVE_EXIT_PORTAL },
  { from: 'delve', to: 'delve', key: HEXOBJECT_KEYS.DELVE_DESCENT },
];

/** A cross-dimension gate is an explicit endpoint relation, independent of item sharing. */
export function gateConnects(from: LocationKey, to: LocationKey, key: string): boolean {
  const roles = { from: boardRoleOf(from), to: boardRoleOf(to) };
  return GATES.some((gate) => gate.from === roles.from && gate.to === roles.to && gate.key === key);
}

const PORTAL_ROLES: readonly BoardRole[] = ['surface', 'delve'];

/** The Heaven-owned portal connects existing locations to the Earth camp. */
export function returnPortalConnects(from: LocationKey): boolean {
  const role = boardRoleOf(from);
  return role !== null && PORTAL_ROLES.includes(role);
}
