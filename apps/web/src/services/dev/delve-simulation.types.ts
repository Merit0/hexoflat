import type { DelveSimulation } from '@hexoflat/engine/delves/simulate-delves';

export const DELVE_SEED_COUNTS = [100, 500] as const;

export interface DelveSimulationRequest {
  profileId: string;
  seeds: (typeof DELVE_SEED_COUNTS)[number];
}

export type DelveSimulationReply = { ok: true; report: DelveSimulation } | { ok: false };
