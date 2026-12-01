import { computed } from 'vue';
import { isDelveLocation } from '@hexoflat/engine/registry/location-key';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { watchedHexes } from '@hexoflat/engine/squads/squad-state';
import type { SquadWatchLayerData } from '@/render/layers/squad-watch-layer';
import { useWorldMapStore } from '@/stores/world-map-store';

export function useSquadViews() {
  const world = useWorldMapStore();

  const watched = computed<SquadWatchLayerData>(() => {
    void world.dirtyTick;
    const map = world.map as HexMapModel | null;
    const inDelve = isDelveLocation(world.currentLocationKey);
    return { inDelve, hexes: map ? watchedHexes(map) : [] };
  });

  return { watched };
}
