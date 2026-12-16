import { assertBoardPlacement, type BoardPlacementScope } from '../../boards/board-dimension';
import HexMapModel from '../../map/models/hex-map-model';
import { HexObjectFactory } from '../../factory/hex-object-factory';
import { placeToken, tokenIdOn } from '../../world/token-commands';

export class SpawnResourceFeature {
  private readonly map: HexMapModel;

  constructor(mapModel: HexMapModel) {
    this.map = mapModel;
  }

  public spawn(now: number, scope?: BoardPlacementScope): boolean {
    let changed = false;

    for (const tile of this.map.tiles) {
      const s = tile.resourceSpawner;
      if (!s?.enabled) continue;
      if (tokenIdOn(this.map, tile) !== null || tile.movementBlocked) continue;

      if (typeof s.nextSpawnAt === 'number' && now >= s.nextSpawnAt) {
        if (scope) assertBoardPlacement(scope, s.proto.hexobjectKey);
        placeToken(
          'CROUPIER',
          this.map,
          tile,
          HexObjectFactory.create(
            this.map.regrownTokenId(tile.coordinates),
            s.proto.hexobjectKey,
            s.proto.overrides,
          ),
        );
        s.nextSpawnAt = null;
        changed = true;
      }
    }

    return changed;
  }
}
