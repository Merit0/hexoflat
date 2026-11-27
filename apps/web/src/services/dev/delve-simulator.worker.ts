import { simulateDelves } from '@hexoflat/engine/delves/simulate-delves';
import type { DelveSimulationReply, DelveSimulationRequest } from './delve-simulation.types';

self.onmessage = ({ data }: MessageEvent<DelveSimulationRequest>) => {
  try {
    const { profileId, seeds } = data;
    const report = simulateDelves(profileId, { seeds });
    self.postMessage({ ok: true, report } satisfies DelveSimulationReply);
  } catch {
    self.postMessage({ ok: false } satisfies DelveSimulationReply);
  }
};
