import { computed } from 'vue';
import { DELVE_LOCATION } from '@hexoflat/engine/content/delves/index';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { watchedHexes } from '@hexoflat/engine/squads/squad-state';
import type { SquadWatchLayerData } from '@/render/layers/squad-watch-layer';
import { useWorldMapStore } from '@/stores/world-map-store';

export function useSquadViews() {
  const world = useWorldMapStore();

  const watched = computed<SquadWatchLayerData>(() => {
    void world.dirtyTick;
    const map = world.map as HexMapModel | null;
    const inDelve = world.currentLocationKey === DELVE_LOCATION;
    return { inDelve, hexes: map ? watchedHexes(map) : [] };
  });

  return { watched };
}
