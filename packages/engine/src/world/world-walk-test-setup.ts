import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import type { WorldReach } from './server-world';
import type { WalkContext } from './world-walk';

export const PLAIN_WALK: WalkContext = { view: 'PLAYER', completeStep: (_before, step) => step };

export function reachPath(reach: WorldReach, target: IHexCoordinates) {
  const entries = new Map(reach.map((entry) => [coordinateKey(entry.at), entry]));
  const path = [];
  let current = target;
  for (
    let entry = entries.get(coordinateKey(current));
    entry;
    entry = entries.get(coordinateKey(current))
  ) {
    path.push(entry.at);
    current = entry.via;
    if (path.length > reach.length) throw new Error('Cyclic route');
  }
  return { path: path.reverse(), origin: current };
}
