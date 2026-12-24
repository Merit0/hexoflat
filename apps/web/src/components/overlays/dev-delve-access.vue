<template>
  <fieldset v-if="maps.length" class="dev-delve-access">
    <legend>{{ t('settings.delveAccess') }}</legend>
    <label>
      <span>{{ t('settings.delveAccessMap') }}</span>
      <select v-model="locationKey" data-testid="settings-dev-delve-map-select" :disabled="saving">
        <option v-for="map in maps" :key="map" :value="map">
          {{ MapRegistry.get(map).title }}
        </option>
      </select>
    </label>
    <template v-if="access">
      <label>
        <input
          data-testid="settings-dev-block-delve-map-checkbox"
          type="checkbox"
          :checked="access.blocked"
          :disabled="saving"
          @change="setBlocked($event)"
        />
        <span>{{ t('settings.blockAllDelvesOnMap') }}</span>
      </label>
      <label v-for="{ id, hex } in entrances" :key="id">
        <input
          :data-testid="`settings-dev-block-delve-entrance-${id}-checkbox`"
          type="checkbox"
          :checked="access.blockedEntrances.includes(id)"
          :disabled="saving || access.blocked"
          @change="setBlocked($event, id)"
        />
        <span>{{
          t('settings.blockDelveEntrance', { col: hex.columnIndex, row: hex.rowIndex })
        }}</span>
      </label>
    </template>
  </fieldset>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { drawnDelveEntrances } from '@hexoflat/engine/content/boards/delve-entrance-spots';
import { LOCATION_KEYS } from '@hexoflat/engine/registry/location-key';
import { MapRegistry } from '@hexoflat/engine/registry/world-map-registry';
import type { DelveAccess } from '@hexoflat/engine/delves/delve-access';
import { delveEntranceId } from '@hexoflat/engine/delves/delve-record';
import { applySavedDelveAccess } from '@/services/delves/delve-projection';
import { requestDelveAccess } from '@/services/dev/delve-access-client';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { useWorldMapStore } from '@/stores/world-map-store';

const { t } = useI18n();
const bannerMessage = useBannerMessageStore();
const world = useWorldMapStore();
const maps = LOCATION_KEYS.filter((map) => drawnDelveEntrances(map).length > 0);
const locationKey = ref(maps.find((map) => map === world.currentLocationKey) ?? maps[0]);
const entrances = computed(() =>
  drawnDelveEntrances(locationKey.value).map(({ hex }) => ({
    id: delveEntranceId(locationKey.value, hex),
    hex,
  })),
);
const access = shallowRef<DelveAccess | null>(null);
const saving = ref(false);

watch(
  locationKey,
  async (map, _previous, onCleanup) => {
    let current = true;
    onCleanup(() => {
      current = false;
    });
    access.value = null;
    if (!map) return;
    const result = await requestDelveAccess(map);
    if (!current) return;
    access.value = result;
    if (result) applySavedDelveAccess(map, result);
    else bannerMessage.showMessage(t('settings.delveAccessLoadFailed'));
  },
  { immediate: true },
);

async function setBlocked(event: Event, entranceId?: string) {
  const input = event.target as HTMLInputElement;
  if (!access.value || saving.value) return;
  saving.value = true;
  const map = locationKey.value;
  const next = await requestDelveAccess(map, { entranceId, blocked: input.checked });
  saving.value = false;
  if (next) {
    access.value = next;
    applySavedDelveAccess(map, next);
  } else {
    input.checked =
      entranceId === undefined
        ? access.value.blocked
        : access.value.blockedEntrances.includes(entranceId);
    bannerMessage.showMessage(t('settings.delveAccessSaveFailed'));
  }
}
</script>

<style scoped>
.dev-delve-access {
  display: grid;
  gap: 10px;
  padding: 14px 16px;
  color: rgba(255, 226, 170, 0.95);
  border: 1px dashed rgba(255, 200, 120, 0.5);
  border-radius: 12px;
}

.dev-delve-access label {
  display: flex;
  gap: 8px;
  align-items: center;
}

.dev-delve-access select {
  margin-left: auto;
}
</style>
