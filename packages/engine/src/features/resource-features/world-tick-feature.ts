import type HexMapModel from '../../map/models/hex-map-model';
import { FinishPendingActionsFeature } from './finish-pending-actions-feature';
import type { IActionContext } from '../../abstraction/abstract-action';

export class WorldTickFeature {
  private readonly map: HexMapModel;

  constructor(map: HexMapModel) {
    this.map = map;
  }

  public tick(ctx: IActionContext): boolean {
    let changed = false;

    changed = new FinishPendingActionsFeature(this.map).finish(ctx) || changed;

    return changed;
  }
}
