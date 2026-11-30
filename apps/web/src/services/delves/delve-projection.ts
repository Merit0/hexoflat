import { computed, shallowRef } from 'vue';
import type { DelveEntranceView, DelvesProjection } from '@hexoflat/engine/delves/delve-projection';
import { isDelveEntranceBlocked, type DelveAccess } from '@hexoflat/engine/delves/delve-access';
import { delveEntranceId } from '@hexoflat/engine/delves/delve-record';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';

export const delveProjection = shallowRef<DelvesProjection>({});
export const activeDelveEntrance = computed(() =>
  Object.values(delveProjection.value).find(({ inside }) => inside),
);
export const activeDelveLevel = computed(() => activeDelveEntrance.value?.level ?? null);

export interface DelveProgressProjection {
  delveEntrances?: DelvesProjection;
}

export function applyDelveProjection({ delveEntrances }: DelveProgressProjection): void {
  delveProjection.value = delveEntrances ?? {};
}

export function applySavedDelveAccess(locationKey: string, access: DelveAccess): void {
  const projection = { ...delveProjection.value };
  const rules = { [locationKey]: access };
  for (const [id, entrance] of Object.entries(projection)) {
    if (!id.startsWith(`${locationKey}.`)) continue;
    const view = { ...entrance };
    delete view.blocked;
    if (isDelveEntranceBlocked(id, rules)) view.blocked = true;
    projection[id] = view;
  }
  delveProjection.value = projection;
}

export function delveEntranceAt(
  locationKey: string,
  hex: IHexCoordinates,
): DelveEntranceView | null {
  return delveProjection.value[delveEntranceId(locationKey, hex)] ?? null;
}
