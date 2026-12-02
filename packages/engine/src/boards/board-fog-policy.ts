import type { BoardFog } from '../content/boards/schemas';
import type { TFogPolicy } from '../map/models/hex-map-model';

export function fogPolicyOf(fog: BoardFog | undefined): TFogPolicy {
  return fog === 'NONE' ? 'ALL_REVEALED' : 'FOG';
}
