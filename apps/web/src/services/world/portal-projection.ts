import { shallowRef } from 'vue';
import type { PortalSwitch } from '@hexoflat/engine/aggregates/progress-state';

export const portalProjection = shallowRef<PortalSwitch>('ON');

export interface PortalProgressProjection {
  portals?: PortalSwitch;
}

export function applyPortalProjection({ portals }: PortalProgressProjection): void {
  portalProjection.value = portals ?? 'ON';
}
