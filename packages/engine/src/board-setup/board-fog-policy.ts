export type TFogPolicy = 'FOG' | 'ALL_REVEALED';

export function fogPolicyOf(fog: 'SIGHT' | 'NONE' | undefined): TFogPolicy {
  return fog === 'NONE' ? 'ALL_REVEALED' : 'FOG';
}
