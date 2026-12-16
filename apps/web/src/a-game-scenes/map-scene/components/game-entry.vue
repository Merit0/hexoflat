<template>
  <hex-world-map v-if="entered" :location-key="locationKey" />
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { CAMP_LOCATION, type LocationKey } from '@hexoflat/engine/registry/location-key';
import { ROUTES } from '@/router/routes';
import { enterGame } from '@/services/player/game-session';
import HexWorldMap from './hex-world-map.vue';

const props = defineProps<{ locationKey?: LocationKey }>();
const router = useRouter();
const entered = ref(false);

onMounted(async () => {
  await enterGame();
  if (!props.locationKey && router.currentRoute.value.name === ROUTES.WORLD)
    await router.replace({ name: ROUTES.WORLD, params: { locationKey: CAMP_LOCATION } });
  entered.value = true;
});
</script>
