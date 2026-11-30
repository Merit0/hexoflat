import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { drawnDelveEntrances } from '@hexoflat/engine/content/boards/delve-entrance-spots';
import { DELVE_PROFILES } from '@hexoflat/engine/content/delves/index';
import { delveEntranceId } from '@hexoflat/engine/delves/delve-record';
import type { DelveSimulation } from '@hexoflat/engine/delves/simulate-delves';
import { delveProjection } from '@/services/delves/delve-projection';
import {
  DELVE_SEED_COUNTS,
  type DelveSimulationReply,
  type DelveSimulationRequest,
} from '@/services/dev/delve-simulation.types';

const profileByEntrance = new Map(
  drawnDelveEntrances().map(({ locationKey, hex, profileId }) => [
    delveEntranceId(locationKey, hex),
    profileId,
  ]),
);

type Simulation = { status: 'running' | 'failed' } | { status: 'done'; report: DelveSimulation };

export function useDevDelveSimulation() {
  const activeProfile = computed(() => {
    const held = Object.entries(delveProjection.value).find(([, { inside }]) => inside)?.[0];
    return held ? profileByEntrance.get(held) : undefined;
  });
  const profileId = ref(activeProfile.value ?? DELVE_PROFILES[0].id);
  const seeds = ref<DelveSimulationRequest['seeds']>(DELVE_SEED_COUNTS[0]);
  const state = shallowRef<Simulation>({ status: 'running' });
  let worker: Worker | undefined;

  function stop() {
    worker?.terminate();
    worker = undefined;
  }

  function run() {
    stop();
    state.value = { status: 'running' };
    try {
      const job = new Worker(
        new URL('../services/dev/delve-simulator.worker.ts', import.meta.url),
        {
          type: 'module',
        },
      );
      worker = job;
      const finish = (reply: DelveSimulationReply) => {
        if (worker !== job) return;
        stop();
        state.value = reply.ok ? { status: 'done', report: reply.report } : { status: 'failed' };
      };
      job.onmessage = ({ data }: MessageEvent<DelveSimulationReply>) => finish(data);
      job.onerror = () => finish({ ok: false });
      job.onmessageerror = () => finish({ ok: false });
      job.postMessage({
        profileId: profileId.value,
        seeds: seeds.value,
      } satisfies DelveSimulationRequest);
    } catch {
      stop();
      state.value = { status: 'failed' };
    }
  }

  watch(activeProfile, (current) => {
    if (current) profileId.value = current;
  });
  watch([profileId, seeds], run, { immediate: true });
  onScopeDispose(stop);

  return { profileId, seeds, state, run };
}
