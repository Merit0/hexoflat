<template>
  <div
    class="overlay-backdrop game-root"
    role="dialog"
    aria-modal="true"
    aria-labelledby="settings-overlay-title"
    tabindex="-1"
    @click.self="close"
  >
    <div class="overlay-card">
      <header class="overlay-header">
        <h2 id="settings-overlay-title">{{ t('settings.title') }}</h2>
        <button class="close-btn" data-testid="settings-close-button" type="button" @click="close">
          {{ t('settings.close') }}
        </button>
      </header>

      <label class="setting-row">
        <input
          data-testid="settings-move-trail-checkbox"
          :checked="uiSettings.showHeroMoveTrail"
          type="checkbox"
          @change="uiSettings.setHeroMoveTrail(($event.target as HTMLInputElement).checked)"
        />
        <span>{{ t('settings.showHeroMoveTrail') }}</span>
      </label>

      <label class="setting-row">
        <span>{{ t('settings.language') }}</span>
        <select
          data-testid="settings-locale-select"
          :value="uiSettings.locale"
          @change="uiSettings.setLocale(($event.target as HTMLSelectElement).value as TLocale)"
        >
          <option v-for="locale in SUPPORTED_LOCALES" :key="locale" :value="locale">
            {{ LOCALE_LABELS[locale] }}
          </option>
        </select>
      </label>

      <label class="setting-row">
        <input
          data-testid="settings-trade-tab-checkbox"
          :checked="uiSettings.tradeTabEnabled"
          type="checkbox"
          @change="uiSettings.setTradeTabEnabled(($event.target as HTMLInputElement).checked)"
        />
        <span>{{ t('settings.tradeTab') }}</span>
      </label>

      <label v-if="isDev" class="setting-row">
        <input
          data-testid="settings-free-shop-refresh-checkbox"
          :checked="uiSettings.freeShopRefresh"
          type="checkbox"
          @change="uiSettings.setFreeShopRefresh(($event.target as HTMLInputElement).checked)"
        />
        <span>{{ t('settings.freeShopRefresh') }}</span>
      </label>

      <label v-if="isDev" class="setting-row">
        <input
          data-testid="settings-tool-ring-checkbox"
          :checked="uiSettings.toolRingEnabled"
          type="checkbox"
          @change="uiSettings.setToolRingEnabled(($event.target as HTMLInputElement).checked)"
        />
        <span>{{ t('settings.toolRing') }}</span>
      </label>

      <label class="setting-row">
        <input
          data-testid="settings-portals-checkbox"
          :checked="portalProjection === 'ON'"
          :disabled="arePortalsLocked"
          type="checkbox"
          @click.prevent="switchPortalSetting('SWITCH_PORTALS')"
        />
        <span>{{ t('settings.portals') }}</span>
      </label>

      <label class="setting-row">
        <input
          data-testid="settings-teleport-checkbox"
          :checked="teleportProjection"
          :disabled="arePortalsLocked"
          type="checkbox"
          @click.prevent="switchPortalSetting('SWITCH_TELEPORT')"
        />
        <span>{{ t('settings.teleport') }}</span>
      </label>

      <button
        v-if="isDev"
        class="dev-btn"
        data-testid="settings-dev-add-will-button"
        type="button"
        @click="heroStore.devGrantWill(DEV_WILL_GRANT)"
      >
        {{ t('settings.devAddWill') }}
      </button>

      <DevDelveAccess v-if="DevDelveAccess" />

      <button
        v-if="isDev"
        class="dev-btn"
        data-testid="settings-dev-add-shield-button"
        type="button"
        @click="heroStore.devAddShield()"
      >
        {{ t('settings.devAddShield') }}
      </button>

      <button
        v-if="isDev"
        class="dev-btn"
        data-testid="settings-dev-add-coins-button"
        type="button"
        @click="grantItem(HEXOBJECT_KEYS.COINS, DEV_COINS_GRANT)"
      >
        {{ t('settings.devAddCoins') }}
      </button>

      <button
        v-if="isDev"
        class="dev-btn"
        data-testid="settings-dev-add-scrolls-button"
        type="button"
        @click="grantItem(HEXOBJECT_KEYS.HERO_PORTAL, 10)"
      >
        {{ t('settings.devAddScrolls') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { useOverlayStore } from '@/stores/overlay-store';
import { useUiSettingsStore } from '@/stores/ui-settings-store';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { sendProgress } from '@/services/inventory/inventory-sync';
import { portalProjection, teleportProjection } from '@/services/world/portal-projection';
import { HEXOBJECT_KEYS, type THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { SUPPORTED_LOCALES, type TLocale } from '@/i18n/locale';

const LOCALE_LABELS: Record<TLocale, string> = {
  uk: 'Українська',
  en: 'English',
};

const { t } = useI18n();
const overlayStore = useOverlayStore();
const uiSettings = useUiSettingsStore();
const heroStore = useHeroStore();
const bannerMessage = useBannerMessageStore();
const world = useWorldMapStore();
const arePortalsLocked = computed(() => heroStore.isHeroMoving || !world.heroCell);

const isDev = import.meta.env.DEV;
const DevDelveAccess = import.meta.env.DEV
  ? defineAsyncComponent(() => import('./dev-delve-access.vue'))
  : null;
const DEV_WILL_GRANT = 50;
const DEV_COINS_GRANT = 500;

function grantItem(key: THexobjectKey, amount: number) {
  const result = useHeroInventoryStore().putToInventory(key, amount);
  if (!result.ok && result.message) bannerMessage.showMessage(result.message);
}

async function switchPortalSetting(command: 'SWITCH_PORTALS' | 'SWITCH_TELEPORT') {
  if (arePortalsLocked.value) return;
  heroStore.isHeroMoving = true;
  try {
    const portals = portalProjection.value === 'ON' ? 'OFF' : 'ON';
    const answer = await sendProgress(
      command,
      command === 'SWITCH_PORTALS' ? { portals } : { teleport: !teleportProjection.value },
      { withKnowledgeRevision: false },
    );
    if (!answer.ok) {
      bannerMessage.showMessage(t('moveBlocked.refusedWithCode', { code: answer.code ?? '' }));
      return;
    }
    const before = world.snapshot;
    await world.refetchWorld();
    if (world.snapshot === before) bannerMessage.showMessage(t('moveBlocked.refused'));
  } finally {
    heroStore.isHeroMoving = false;
  }
}

function close() {
  overlayStore.closeOverlay('settings');
}
</script>

<style scoped>
.dev-btn {
  min-height: 40px;
  border-radius: 12px;
  border: 1px dashed rgba(255, 200, 120, 0.5);
  background: rgba(255, 200, 120, 0.08);
  color: rgba(255, 226, 170, 0.95);
  font-weight: 800;
  letter-spacing: 0.06em;
  cursor: pointer;
}

.overlay-backdrop {
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 24px;
}

.overlay-card {
  width: min(460px, 92vw);
  max-height: calc(100dvh - 48px);
  overflow-y: auto;
  display: grid;
  gap: 18px;
  padding: 20px;
  border-radius: 18px;
  background: rgba(10, 13, 18, 0.96);
  border: 1px solid rgba(190, 220, 255, 0.16);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.48);
}

.overlay-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.overlay-header h2 {
  margin: 0;
  color: rgba(240, 248, 255, 0.96);
  font-size: 1.1rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.setting-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(190, 220, 255, 0.12);
  color: rgba(220, 235, 255, 0.92);
  cursor: pointer;
}

.setting-row input {
  width: 18px;
  height: 18px;
}

.setting-row select {
  margin-left: auto;
  border-radius: 8px;
  border: 1px solid rgba(190, 220, 255, 0.16);
  background: rgba(255, 255, 255, 0.06);
  color: rgba(240, 248, 255, 0.95);
  padding: 6px 10px;
}

.close-btn {
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 10px;
  padding: 8px 12px;
  background: rgba(255, 255, 255, 0.06);
  color: rgba(240, 248, 255, 0.95);
  cursor: pointer;
}
</style>
