import { type HexEngineState } from '../commands/apply-command';
import { buildHero, createContext } from '../commands/command-test-context';
import { createKnowledgeState } from '../knowledge/state';
import { grantWill } from '../knowledge/will';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { MapRegistry, type LocationKey } from '../registry/world-map-registry';
import { emptyInventoryState, mintItem } from '../inventory/inventory-state';
import { toAggregate } from '../inventory/inventory-adapter';
import { countItem } from '../inventory/plan-stock';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { tokenIdOn } from '../world/token-commands';
import { inTestGame } from '../world/game-boards-test-setup';

const SCROLL = HEXOBJECT_KEYS.RETURN_SCROLL;

export function setup(
  options: {
    location?: LocationKey;
    boardKind?: 'STATIC' | 'DUNGEON';
    will?: number;
    scrolls?: number;
    combat?: boolean;
    teleportRank?: number;
  } = {},
) {
  const locationKey = options.location ?? 'silesia';
  const { map } = inTestGame(
    MapRegistry.get(locationKey).create({
      boardId: locationKey,
      seed: '',
    }),
  );
  const free = map.cells.filter(
    (t) => t.cellType === 'ground' && tokenIdOn(map, t) === null && !t.mapConnector,
  );
  const isFree = (c: IHexCoordinates) => {
    const n = map.cells.find((x) => coordinateKey(x.coordinates) === coordinateKey(c));
    return !!n && n.cellType === 'ground' && tokenIdOn(map, n) === null && !n.mapConnector;
  };
  const heroTile = free.find((t) => getHexNeighbors(t.coordinates).some(isFree))!;
  const hero = buildHero({ coordinates: { ...heroTile.coordinates } });
  const knowledge = createKnowledgeState(hero.id);
  knowledge.current = 0;
  knowledge.skills = { a_crest: 1, a_teleport: options.teleportRank ?? 6 };
  grantWill(knowledge, options.will ?? 20, { kind: 'dev', ref: 'test' });
  const state: HexEngineState = {
    map,
    heroes: { [hero.id]: hero },
    knowledge,
    location: { locationKey, mapId: 'map-1', boardKind: options.boardKind ?? 'STATIC' },
  };
  const inventory = emptyInventoryState(hero.id);
  const scrollCount = options.scrolls ?? 1;
  if (scrollCount > 0)
    inventory.bag[0] = mintItem(inventory, HEXOBJECT_KEYS.RETURN_SCROLL, scrollCount);
  state.inventory = inventory;
  const base = createContext();
  const ctx = createContext({
    worldMap: { ...base.worldMap, combatActive: options.combat ?? false },
  });
  const target = getHexNeighbors(hero.coordinates).find(isFree)!;
  return {
    state,
    hero,
    ctx,
    target,
    scrolls: () => (state.inventory ? countItem(toAggregate(state.inventory), SCROLL) : 0),
  };
}

export const open = (heroId: string, target: IHexCoordinates) =>
  ({ type: 'OPEN_PORTAL', payload: { heroId, target } }) as const;
export const enter = (heroId: string) => ({ type: 'ENTER_PORTAL', payload: { heroId } }) as const;

export function tileAt(state: HexEngineState, c: IHexCoordinates) {
  return state.map.cells.find((t) => coordinateKey(t.coordinates) === coordinateKey(c))!;
}
