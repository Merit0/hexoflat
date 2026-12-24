<template>
  <Transition name="action-alert">
    <div
      v-if="displayMessage"
      class="action-alert-banner"
      :class="`is-${bannerMessage.tone}`"
      :data-tone="bannerMessage.tone"
      data-testid="action-alert-banner"
    >
      {{ displayMessage
      }}<template v-if="bannerMessage.willCost !== null">
        (<span class="action-alert-cost" data-testid="action-alert-will-cost">{{
          bannerMessage.willCost
        }}</span
        >)</template
      ><span v-if="bannerMessage.tone === 'warn'" class="action-alert-mark" aria-hidden="true"
        >!</span
      >
      <img
        v-if="iconSrc"
        class="action-alert-icon"
        :src="iconSrc"
        alt=""
        aria-hidden="true"
        :data-testid="`action-alert-${bannerMessage.icon}-icon`"
      />
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { getPrototype } from '@hexoflat/engine';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { useBannerMessageStore } from '@/stores/banner-message-store';

const bannerMessage = useBannerMessageStore();

const ICON_SOURCES = {
  will: '/board-assets/will-icon-image.png',
  coins: getPrototype(HEXOBJECT_KEYS.COINS).spritePath ?? '',
} as const;

const iconSrc = computed(() => (bannerMessage.icon ? ICON_SOURCES[bannerMessage.icon] : null));

const displayMessage = computed(() => bannerMessage.text?.replace(/\.+$/, '') ?? null);
</script>

<style scoped>
.action-alert-banner {
  position: absolute;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);

  max-width: min(420px, calc(100% - 48px));
  padding: 12px 20px;
  text-align: center;

  border-radius: 12px;
  background: rgba(20, 14, 10, 0.94);
  border: 1px solid rgba(255, 200, 130, 0.4);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.5);

  color: #f2e9d3;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.4;

  z-index: 200;
  pointer-events: none;
}

.action-alert-banner.is-success {
  border-color: rgba(141, 255, 176, 0.5);
}

.action-alert-mark {
  margin-left: 6px;
  color: #ff4d4d;
  font-size: 1.6em;
  font-weight: 900;
  text-shadow: 0 0 8px rgba(255, 77, 77, 0.6);
  vertical-align: -0.1em;
}

.action-alert-cost {
  color: #ffd84d;
  font-weight: 900;
}

.action-alert-icon {
  width: 1.5em;
  height: 1.5em;
  margin-left: 6px;
  vertical-align: -0.35em;
}

.action-alert-enter-active,
.action-alert-leave-active {
  transition:
    opacity 300ms ease,
    transform 300ms ease;
}

.action-alert-enter-from,
.action-alert-leave-to {
  opacity: 0;
  transform: translate(-50%, 16px);
}
</style>
