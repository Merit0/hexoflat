import { returnPortalConnects } from '../dimensions/world-connections';
import { CAMP_PORTAL_SPOT } from '../content/boards/camp-portal-spot';
import { isTerrainPassable } from '../boards/terrain';
import type { HeroState } from '../hero-movement/hero-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { isCampLocation, type LocationKey } from '../registry/location-key';
import { getPortalAbility, type SkillRanks } from '../skills/skill-rules';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import {
  heroPortal,
  type PlannedPortalLink,
  type PortalCloseReason,
  type PortalLink,
} from './portal-state';
import type { BoardKind } from '../registry/board-kind';
import { journeyOf, portalTargetOf } from '../world/journey';
import { tokenIdOn, tokenOn } from '../world/token-commands';

export type { BoardKind };

export interface PortalLocation {
  locationKey: LocationKey;
  mapId: string;
  boardKind: BoardKind;
}

export type OpenPortalRejection =
  | 'HERO_NOT_FOUND'
  | 'NO_LOCATION'
  | 'IN_CAMPING'
  | 'IN_COMBAT'
  | 'PORTAL_ALREADY_OPEN'
  | 'NOT_ADJACENT'
  | 'NO_TILE'
  | 'NOT_GROUND'
  | 'TILE_OCCUPIED'
  | 'EXIT_HEX'
  | 'NO_SCROLL'
  | 'NOT_AN_ANGEL'
  | 'INSUFFICIENT_WILL'
  | 'NO_WILL_STATE';

export type EnterPortalRejection =
  'HERO_NOT_FOUND' | 'NO_LOCATION' | 'IN_COMBAT' | 'NO_PORTAL' | 'NOT_ADJACENT' | 'NOT_YOUR_PORTAL';

export type PortalCostResult =
  { ok: true; cost: number } | { ok: false; reason: 'NO_SCROLL' | 'NOT_AN_ANGEL' };

export function resolvePortalCost(
  skills: SkillRanks | undefined,
  scrollCount: number,
): PortalCostResult {
  if (scrollCount < 1) return { ok: false, reason: 'NO_SCROLL' };
  const ability = getPortalAbility(skills ?? {});
  return ability.unlocked
    ? { ok: true, cost: ability.willCost }
    : { ok: false, reason: 'NOT_AN_ANGEL' };
}

export function planPortalOpening(
  map: HexMapModel,
  hero: HeroState,
  heroes: Record<string, HeroState>,
  target: IHexCoordinates,
  location: PortalLocation,
  combatActive: boolean,
): { ok: true; link: PlannedPortalLink } | { ok: false; reason: OpenPortalRejection } {
  if (isCampLocation(location.locationKey)) return { ok: false, reason: 'IN_CAMPING' };
  if (!returnPortalConnects(location.locationKey)) return { ok: false, reason: 'NO_LOCATION' };
  if (combatActive) return { ok: false, reason: 'IN_COMBAT' };
  if (heroPortal(hero)) return { ok: false, reason: 'PORTAL_ALREADY_OPEN' };
  if (hexDistance(hero.coordinates, target) !== 1) return { ok: false, reason: 'NOT_ADJACENT' };

  const key = coordinateKey(target);
  const tile = map.cells.find((t) => coordinateKey(t.coordinates) === key);
  if (!tile) return { ok: false, reason: 'NO_TILE' };
  if (tile.terrain !== 'ground' || !isTerrainPassable(tile.terrain)) {
    return { ok: false, reason: 'NOT_GROUND' };
  }
  if (tile.exit) return { ok: false, reason: 'EXIT_HEX' };
  const occupiedByHero = Object.values(heroes).some((h) => coordinateKey(h.coordinates) === key);
  if (tokenIdOn(map, tile) !== null || tile.movementBlocked || occupiedByHero)
    return { ok: false, reason: 'TILE_OCCUPIED' };

  return {
    ok: true,
    link: {
      originLocationKey: location.locationKey,
      originMapId: location.mapId,
      originHex: { ...target },
      campHex: { ...CAMP_PORTAL_SPOT },
      campTokenId: null,
    },
  };
}

export interface PortalDestination {
  locationKey: LocationKey;
  mapId: string | null;
  arrivalNear: IHexCoordinates | null;
  closesPair: boolean;
}

export function planPortalEntry(
  map: HexMapModel,
  hero: HeroState,
  location: PortalLocation,
  combatActive: boolean,
):
  | { ok: true; destination: PortalDestination; portalHex: IHexCoordinates }
  | {
      ok: false;
      reason: EnterPortalRejection;
    } {
  if (combatActive) return { ok: false, reason: 'IN_COMBAT' };

  const adjacent = map.cells.filter(
    (t) =>
      tokenOn(map, t)?.hexobjectKey === HEXOBJECT_KEYS.RETURN_PORTAL &&
      hexDistance(hero.coordinates, t.coordinates) === 1,
  );
  if (adjacent.length === 0) {
    const anyPortal = map.cells.some(
      (t) => tokenOn(map, t)?.hexobjectKey === HEXOBJECT_KEYS.RETURN_PORTAL,
    );
    return { ok: false, reason: anyPortal ? 'NOT_ADJACENT' : 'NO_PORTAL' };
  }

  const link = heroPortal(hero);
  const owned = link
    ? adjacent.find((t) => isPairPortal(link, location, tokenIdOn(map, t)!))
    : undefined;
  if (!link || !owned) return { ok: false, reason: 'NOT_YOUR_PORTAL' };
  if (!returnPortalConnects(link.originLocationKey)) return { ok: false, reason: 'NO_LOCATION' };

  const target = portalTargetOf(
    journeyOf({
      presence: {
        locationKey: location.locationKey,
        mapId: location.mapId,
        coordinates: hero.coordinates,
      },
      portal: link,
    }),
  );
  return {
    ok: true,
    portalHex: { ...owned.coordinates },
    destination: {
      locationKey: target.board,
      mapId: target.mapId,
      arrivalNear: target.cell,
      closesPair: isCampLocation(location.locationKey),
    },
  };
}

function isPairPortal(link: PortalLink, location: PortalLocation, tokenId: string): boolean {
  return isCampLocation(location.locationKey)
    ? link.campTokenId === tokenId
    : link.originTokenId === tokenId;
}

export interface LocationTransition {
  kind: 'ENTER_PORTAL' | 'GATE' | 'DEATH' | 'FLEE';
}

export function closePortalOnTransition(
  hero: HeroState,
  transition: LocationTransition,
): { closes: false } | { closes: true; reason: PortalCloseReason; link: PortalLink } {
  const link = heroPortal(hero);
  if (!link || transition.kind === 'ENTER_PORTAL') return { closes: false };
  return {
    closes: true,
    reason: transition.kind === 'GATE' ? 'OTHER_GATE' : transition.kind,
    link,
  };
}
