import { computed } from 'vue';
import { DELVE_LOCATION } from '@hexoflat/engine/content/delves/index';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { placedSquads, watchedHexes } from '@hexoflat/engine/squads/squad-state';
import { squadSees, squadVisionRange } from '@hexoflat/engine/squads/squad-vision';
import type { SquadWatchLayerData } from '@/render/layers/squad-watch-layer';
import { useWorldMapStore } from '@/stores/world-map-store';

function delveWatchedHexes(map: HexMapModel) {
  const zones = placedSquads(map)
    .filter(({ tile }) => tile.isRevealed)
    .map(({ tile, squad: { creature } }) => ({
      from: tile.coordinates,
      radius: creature.visionRange ?? squadVisionRange(creature.squad.members),
    }));
  return map.tiles
    .map(({ coordinates }) => coordinates)
    .filter((at) => zones.some(({ from, radius }) => squadSees(from, radius, at)));
}

export function useSquadViews() {
  const world = useWorldMapStore();

  const watched = computed<SquadWatchLayerData>(() => {
    void world.dirtyTick;
    const map = world.map as HexMapModel | null;
    const inDelve = world.currentLocationKey === DELVE_LOCATION;
    return { inDelve, hexes: map ? (inDelve ? delveWatchedHexes(map) : watchedHexes(map)) : [] };
  });

  return { watched };
}
