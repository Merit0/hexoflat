<template>
  <div class="card">
    <header class="card__head">
      <div class="card__titles">
        <div class="card__heading">
          <h4 class="card__title" data-testid="hex-info-title">{{ view.title }}</h4>
          <span
            v-if="view.count !== null"
            class="card__count"
            :class="{ 'is-depleted': view.count === 0 }"
            data-testid="hex-info-count"
            >×{{ view.count }}</span
          >
        </div>
        <span v-if="view.kind" class="card__kind" data-testid="hex-info-kind">{{ view.kind }}</span>
        <span v-if="subtitle" class="card__subtitle">{{ subtitle }}</span>
      </div>
    </header>

    <div
      class="card__divider"
      :style="{ '--gem': view.tokenType?.color ?? '#d9a553' }"
      :data-light="view.tokenType?.tone ?? 'none'"
      data-testid="hex-info-divider"
      aria-hidden="true"
    >
      <span />
    </div>

    <p v-if="view.description" class="card__flavor">{{ view.description }}</p>
    <p v-if="view.beneath" class="card__beneath" data-testid="hex-info-beneath">
      {{ view.beneath }}
    </p>
    <p v-if="view.note" class="card__flavor" data-testid="hex-info-note">{{ view.note }}</p>

    <section v-if="view.sealed" class="card__readout" data-testid="hex-info-readout">
      <div
        class="card__seal"
        :class="sealClass"
        :data-state="sealState"
        data-testid="hex-info-seal"
      >
        <svg v-if="view.empty" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="7" />
        </svg>
        <svg v-else-if="view.broken" viewBox="0 0 24 24" aria-hidden="true">
          <path :d="ICON_PATHS.victory" />
        </svg>
        <svg v-else-if="view.locked" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="5" y="11" width="14" height="9" rx="1.5" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
        <svg v-else viewBox="0 0 24 24" aria-hidden="true">
          <path :d="ICON_PATHS.hand" />
        </svg>
        {{ sealLabel }}
      </div>
    </section>

    <ul v-if="rows.length" class="card__stats">
      <li v-for="row in rows" :key="row.id" class="card__stat">
        <svg class="card__stat-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path :d="ICON_PATHS[row.icon]" />
        </svg>
        <span class="card__stat-label">{{ row.label }}</span>
        <strong class="card__stat-value">{{ row.value }}</strong>
      </li>
    </ul>

    <hex-info-actions :actions="view.actions" class="card__actions" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { ICON_PATHS, type TIconName } from '@/components/gui/icons/item-icons';
import HexInfoActions from './hex-info-actions.vue';
import type { TokenCard } from './token-card';

const ICON_BY_STAT: Record<string, TIconName> = {
  weight: 'weight',
  amount: 'stack',
};

const props = defineProps<{ view: TokenCard }>();
const { t } = useI18n();

const sealState = computed(() => {
  if (props.view.broken) return 'broken';
  if (props.view.empty) return 'empty';
  return props.view.locked ? 'locked' : 'interactable';
});

const sealClass = computed(() => {
  if (props.view.broken) return 'is-broken';
  if (props.view.empty) return 'is-empty';
  return props.view.locked ? 'is-locked' : 'is-open';
});

const sealLabel = computed(() => {
  if (props.view.broken) return t('hexInfo.tags.broken');
  if (props.view.empty) return t('hexInfo.tags.empty');
  return props.view.locked ? t('hexInfo.tags.locked') : t('hexInfo.tags.interactable');
});

const subtitle = computed(() => {
  const { empty, subtitle: text, description } = props.view;
  return empty || text === description ? null : text;
});
const rows = computed(() =>
  props.view.stats.map((entry) => ({ ...entry, icon: ICON_BY_STAT[entry.id] ?? 'star' })),
);
</script>

<style scoped>
.card {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.card__head {
  display: flex;
  justify-content: center;
}
.card__titles {
  display: grid;
  flex: 1;
  min-width: 0;
  justify-items: center;
  gap: 6px;
}
.card__heading {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 6px;
  max-width: 100%;
}
.card__title {
  min-width: 0;
  margin: 0;
  color: #f1d9a4;
  font-family: 'Alegreya SC', var(--font-main, serif), serif;
  font-size: 1.35rem;
  font-weight: 700;
  line-height: 1.05;
  text-align: center;
  text-shadow: 0 2px 4px rgba(0, 0, 0, 0.6);
  overflow-wrap: anywhere;
}
.card__count {
  flex: none;
  color: #86e38e;
  font-family: 'Alegreya Sans', var(--font-main, serif), sans-serif;
  font-size: 1.15rem;
  font-variant-numeric: lining-nums;
  font-weight: 800;
  line-height: 1.05;
  text-shadow: 0 2px 4px rgba(0, 0, 0, 0.6);
  white-space: nowrap;
}
.card__count.is-depleted {
  color: #9a968e;
}
.card__beneath {
  margin: 0;
  color: var(--muted);
  font-size: 0.8rem;
  text-align: center;
}
.card__kind {
  padding: 2px 12px;
  border: 1px solid color-mix(in srgb, var(--accent) 55%, #5a4a30);
  background: rgba(255, 255, 255, 0.03);
  clip-path: polygon(8px 0, calc(100% - 8px) 0, 100% 50%, calc(100% - 8px) 100%, 8px 100%, 0 50%);
  color: #e6d3a8;
  font-size: 0.64rem;
  font-weight: 800;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  white-space: nowrap;
}
.card__subtitle {
  color: var(--muted);
  font-size: 0.8rem;
  text-align: center;
}
.card__divider {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 8px;
  background: linear-gradient(90deg, transparent, #b98a43 20%, #b98a43 80%, transparent) center /
    100% 1px no-repeat;
}
.card__divider span {
  width: 8px;
  height: 8px;
  background: var(--gem);
  box-shadow: 0 0 6px color-mix(in srgb, var(--gem) 60%, transparent);
  transform: rotate(45deg) scale(0.85);
}
.card__flavor {
  margin: 0;
  color: #d8ccb2;
  font-size: 0.85rem;
  font-style: italic;
  line-height: 1.3;
  text-align: center;
  overflow-wrap: anywhere;
}
.card__readout {
  display: grid;
  justify-items: center;
  padding: 6px 8px;
  border: 1px solid rgba(185, 138, 67, 0.4);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.04);
}
.card__seal {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.9rem;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.card__seal svg {
  width: 22px;
  height: 22px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.card__seal.is-locked {
  color: #e8b865;
}
.card__seal.is-broken {
  color: #e0705c;
}
.card__seal.is-empty {
  color: #a99a82;
}
.card__seal.is-open {
  color: #7bd88f;
}
.card__stats {
  display: grid;
  margin: 0;
  padding: 2px 0;
  list-style: none;
  border: 1px solid rgba(185, 138, 67, 0.45);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.04);
}
.card__stat {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
}
.card__stat + .card__stat {
  border-top: 1px solid rgba(185, 138, 67, 0.25);
}
.card__stat-icon {
  flex: none;
  width: 18px;
  height: 18px;
  fill: none;
  stroke: #cdbf9f;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.card__stat-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: #e3dccb;
  font-size: 0.9rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.card__stat-value {
  color: #f4efe2;
  font-size: 1.1rem;
  font-weight: 800;
}
.card .card__actions {
  margin: 0;
  justify-self: stretch;
}
</style>
