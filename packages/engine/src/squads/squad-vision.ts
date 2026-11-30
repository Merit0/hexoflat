import { BATTLE_CREATURES } from '../battle/battle-catalogue';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { getPrototype } from '../content/content-accessors';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { hexDistance } from '../utils/hex-utils';

export function squadVisionRange(members: readonly string[]): number {
  return Math.max(0, ...members.map((kind) => BATTLE_CREATURES[kind]?.visionRange ?? 0));
}

export function squadWatchRadius(
  squad: { watcher: boolean; members: readonly string[] },
  radius?: number,
): number {
  return squad.watcher ? (radius ?? squadVisionRange(squad.members)) : 0;
}

export function squadKeyVisionRange(key: THexobjectKey): number {
  const prototype = getPrototype(key);
  const squad =
    prototype.groupType === EHexobjectGroup.CREATURE ? prototype.creature.squad : undefined;
  return squadVisionRange(squad?.members ?? []);
}

export function squadSees(from: IHexCoordinates, range: number, at: IHexCoordinates): boolean {
  return range > 0 && hexDistance(from, at) <= range;
}
