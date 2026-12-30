import { contentKey } from '../content/content-keys';
import type { DelveBoundary } from '../content/delves/delve-profile-schema';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { restoreStacks } from './restore-placement';
import { refuseMissingCell } from './saved-board';
import { drawnTokenIds } from './token-ids';

export function layDelveBoundary(
  map: HexMapModel,
  border: readonly IHexCoordinates[],
  { hexobjectKey, instances }: DelveBoundary,
): void {
  const kind = contentKey(hexobjectKey);
  const stacks = border.map((at) => ({
    at,
    tokens: drawnTokenIds(map.id, at, instances).map((id) => HexObjectFactory.create(id, kind)),
  }));
  restoreStacks(map, stacks, refuseMissingCell);
}
