import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import {
  EHexobjectGroup,
  type ICreature,
  type ISquad,
  type THexobject,
} from '../abstraction/hexobject-abstraction';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { getMeta } from '../content/content-accessors';
import { hexDistance } from '../utils/hex-utils';
import { squadThreat, type Threat, type ThreatProfile } from '../battle/threat';
import { squadIdsOf, type BattleSquad, type EngagementSquads } from './engagement';
import { squadSees, squadWatchRadius } from './squad-vision';

export type SquadObject = Extract<THexobject, { groupType: EHexobjectGroup.CREATURE }> & {
  creature: ICreature & { squad: ISquad };
};

export interface PlacedSquad {
  tile: HexTileModel;
  squad: SquadObject;
}

export interface SquadView {
  id: string;
  hexobjectKey: THexobjectKey;
  coordinates: IHexCoordinates;
  title: string;
  scouted: boolean;
  count: number;
  leaderKind: string;
  members: (string | null)[];
  threat: Threat;
  watcher: boolean;
  zoneRadius: number;
  boss: boolean;
}

export function asSquad(obj: THexobject | null | undefined): SquadObject | null {
  if (obj?.groupType !== EHexobjectGroup.CREATURE || !obj.creature.squad) return null;
  return obj as SquadObject;
}

export function placedSquads(map: HexMapModel): PlacedSquad[] {
  return map.tiles.flatMap((tile) => {
    const squad = asSquad(tile.hexobject);
    return squad ? [{ tile, squad }] : [];
  });
}

export function findSquad(map: HexMapModel, squadId: string): PlacedSquad | null {
  return placedSquads(map).find((p) => p.squad.id === squadId) ?? null;
}

export interface ListedSquad {
  tile: { coordinates: IHexCoordinates };
  squad: SquadObject;
}

export function listedEngagedSquads(
  engagement: EngagementSquads & { squads?: readonly BattleSquad[] },
): ListedSquad[] | null {
  const listed = new Map(
    (engagement.squads ?? []).flatMap(({ coordinates, hexobject }) => {
      const squad = asSquad(hexobject as THexobject);
      return squad
        ? [[squad.id, { tile: { coordinates: { ...coordinates } }, squad }] as const]
        : [];
    }),
  );
  const groups = squadIdsOf(engagement).map((id) => listed.get(id));
  return groups.every((group) => group !== undefined) ? groups : null;
}

export function engagedSquads(
  map: HexMapModel,
  engagement: EngagementSquads,
): PlacedSquad[] | null {
  const placed = new Map(placedSquads(map).map((group) => [group.squad.id, group]));
  const groups = squadIdsOf(engagement).map((id) => placed.get(id));
  return groups.every((group) => group !== undefined) ? groups : null;
}

export function isAdjacent(a: IHexCoordinates, b: IHexCoordinates): boolean {
  return hexDistance(a, b) === 1;
}

export function compositionKnown(squad: SquadObject): boolean {
  return !!squad.creature.scouted || squad.creature.squad.members.length === 1;
}

export function viewSquad(placed: PlacedSquad, hero: ThreatProfile): SquadView {
  const { squad, tile } = placed;
  const def = squad.creature.squad;
  const known = compositionKnown(squad);
  return {
    id: squad.id,
    hexobjectKey: squad.hexobjectKey,
    coordinates: { ...tile.coordinates },
    title: getMeta(squad.hexobjectKey).title,
    scouted: known,
    count: def.members.length,
    leaderKind: def.members[0],
    members: def.members.map((kind, i) => (known || i === 0 ? kind : null)),
    threat: squadThreat(def.members, hero),
    watcher: def.watcher,
    zoneRadius: squadWatchRadius(def, squad.creature.visionRange),
    boss: def.boss,
  };
}

export function projectSquads(map: HexMapModel, hero: ThreatProfile): SquadView[] {
  return placedSquads(map)
    .filter((p) => p.tile.isRevealed)
    .map((p) => viewSquad(p, hero));
}

function watchZones(map: HexMapModel, revealedOnly: boolean) {
  return placedSquads(map).flatMap((placed) => {
    const {
      tile,
      squad: { creature },
    } = placed;
    const radius = squadWatchRadius(creature.squad, creature.visionRange);
    return radius > 0 && (!revealedOnly || tile.isRevealed) ? [{ placed, radius }] : [];
  });
}

export function watchedHexes(map: HexMapModel): IHexCoordinates[] {
  const zones = watchZones(map, true);
  return map.tiles
    .map(({ coordinates }) => coordinates)
    .filter((at) =>
      zones.some(({ placed, radius }) => squadSees(placed.tile.coordinates, radius, at)),
    );
}

export function squadsSeeing(
  map: HexMapModel,
  at: IHexCoordinates,
  revealedOnly = false,
): PlacedSquad[] {
  return watchZones(map, revealedOnly)
    .filter(({ placed, radius }) => squadSees(placed.tile.coordinates, radius, at))
    .map(({ placed }) => placed);
}
