import { shallowRef } from 'vue';
import type { PortalSwitch } from '@hexoflat/engine/aggregates/progress-state';

export const portalProjection = shallowRef<PortalSwitch>('ON');

export const teleportProjection = shallowRef(false);

export interface PortalProgressProjection {
  teleport?: boolean;
  portals?: PortalSwitch;
}

export function applyPortalProjection({ portals, teleport }: PortalProgressProjection): void {
  teleportProjection.value = teleport ?? false;
  portalProjection.value = portals ?? 'ON';
}
