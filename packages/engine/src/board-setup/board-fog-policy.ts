import type { TFogPolicy } from '../map/models/hex-map-model';

export function fogPolicyOf(fog: 'SIGHT' | 'NONE' | undefined): TFogPolicy {
  return fog === 'NONE' ? 'ALL_REVEALED' : 'FOG';
}
