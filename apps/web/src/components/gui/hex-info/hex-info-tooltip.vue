<template>
  <hex-info-popover :view="view" :anchor="target?.anchor ?? null" :hover-key="hoveredKey" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useActiveMapContext } from '@/composables/use-active-map-context';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { knowledgePanelMode } from '@/composables/use-knowledge-panel';
import { useHexHoverInfo } from '@/composables/use-hex-hover-info';
import { useWorldMapStore } from '@/stores/world-map-store';
import {
  EHexobjectGroup,
  type THexobject,
} from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { activeDelveLevel, delveEntranceAt } from '@/services/delves/delve-projection';
import { withDelveEntrance } from '@/services/delves/delve-messages';
import { buildHexInfo } from '@/services/hex-info/build-hex-info';
import { tokenDescription } from '@/services/tokens/token-text';
import HexInfoPopover from './hex-info-popover.vue';

const i18n = useI18n();
const t = (key: string, params?: Record<string, unknown>) => i18n.t(key, params ?? {});
const te = (key: string) => i18n.te(key);
const activeMap = useActiveMapContext();
const heroToolStore = useHeroToolStore();
const worldStore = useWorldMapStore();
const { target } = useHexHoverInfo();

const hoveredKey = computed(() => {
  const coordinates = target.value?.coordinates;
  return coordinates ? `${coordinates.columnIndex}:${coordinates.rowIndex}` : null;
});

function entranceAt(object: THexobject, hex: IHexCoordinates) {
  return activeMap.value.kind === 'world' && object.hexobjectKey === HEXOBJECT_KEYS.CAVE_ENTRANCE
    ? delveEntranceAt(worldStore.currentLocationKey, hex)
    : null;
}

const view = computed(() => {
  const key = hoveredKey.value;
  if (
    !key ||
    activeMap.value.kind === 'battle' ||
    heroToolStore.isDragging ||
    knowledgePanelMode.value
  ) {
    return null;
  }
  const [columnIndex, rowIndex] = key.split(':').map(Number);
  const object = activeMap.value.objectAt({ columnIndex, rowIndex });
  if (!object) return null;
  const built = buildHexInfo(object, t(`itemTooltip.group.${object.groupType}`), t, te);
  if (
    activeMap.value.kind === 'world' &&
    object.hexobjectKey === HEXOBJECT_KEYS.CAVE_EXIT &&
    activeDelveLevel.value &&
    activeDelveLevel.value.number > 1
  ) {
    return {
      ...built,
      title: t('delve.ascent.title'),
      subtitle: null,
      description: t('delve.ascent.description'),
    };
  }
  const entrance = entranceAt(object, { columnIndex, rowIndex });
  const info = entrance ? withDelveEntrance(built, entrance, t) : built;
  if (object.groupType !== EHexobjectGroup.TOOL && object.groupType !== EHexobjectGroup.EQUIPMENT) {
    return info;
  }
  const { token, description } = object;
  const catalogue = description && te(description) ? t(description) : (description ?? null);
  return {
    ...info,
    kind: '',
    subtitle: null,
    description: token?.uniqueKey ? tokenDescription(token)[0] : catalogue,
    stats: [],
    tags: [],
    actions: [],
    headline: null,
  };
});
</script>
