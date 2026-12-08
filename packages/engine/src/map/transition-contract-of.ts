import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { IHexMapPlacement } from '../abstraction/hex-map-placement';
import { withTransitionOverrides, type TransitionContract } from '../content/transition-contract';
import { EHexActionType } from '../enums/hex-action-type';
import { DELVE_LOCATION } from '../registry/location-key';
import { assertNever } from '../utils/assert-never';
import { coordinateKey } from '../utils/hex-utils';
import type { IHexCoordinates } from './interfaces/hex-tile-config-interface';
import { objectActionDestination } from './object-transition';
import type HexMapModel from './models/hex-map-model';
import type { HexTileModel } from './models/hex-tile-model';
import { tokenOn } from '../world/token-commands';

export function placementOverridesAt(
  config: readonly IHexMapPlacement[],
  coordinates: IHexCoordinates,
  hexobject: THexobject | null,
): Record<string, unknown> | undefined {
  if (!hexobject) return undefined;
  const at = coordinateKey(coordinates);
  return config.find(
    (placement) =>
      placement.hexobject?.hexobjectKey === hexobject.hexobjectKey &&
      placement.coordinates.some((spot) => coordinateKey(spot) === at),
  )?.hexobject?.overrides;
}

export function transitionContractOf(
  object: THexobject | null | undefined,
  overrides?: Record<string, unknown>,
): TransitionContract | null {
  const destination = objectActionDestination(object, EHexActionType.ENTER);
  if (destination?.type !== 'WORLD' || !destination.transition) return null;
  return withTransitionOverrides(destination.transition, overrides);
}

export function tileTransitionContract(
  map: HexMapModel,
  tile: HexTileModel,
): TransitionContract | null {
  const object = tokenOn(map, tile);
  return transitionContractOf(object, placementOverridesAt(map.config, tile.coordinates, object));
}

export function transitionNamedBoard({ to }: TransitionContract): string | null {
  switch (to.source) {
    case 'BOARD':
      return to.board;
    case 'DELVE':
    case 'LEVEL_DOWN':
      return DELVE_LOCATION;
    case 'LEVEL_UP':
      return to.orphanBoard;
    case 'VISIT_EXIT':
      return null;
    default:
      return assertNever(to);
  }
}
