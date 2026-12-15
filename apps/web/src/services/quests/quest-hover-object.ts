import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import type { THexobject } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS, type THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { hoverId } from '@hexoflat/engine/boards/token-ids';
import type { QuestFieldModel } from './quest-field-model';

export function questHoverObject(model: QuestFieldModel, hex: IHexCoordinates): THexobject | null {
  const key = coordinateKey(hex);
  if (model.exit && coordinateKey(model.exit) === key)
    return HexObjectFactory.create(hoverId(hex), HEXOBJECT_KEYS.CAMPING_ENTRANCE);
  const border = model.border.find((entry) => coordinateKey(entry.hex) === key);
  if (border) {
    const object = HexObjectFactory.create(hoverId(hex), border.objectKey);
    object.isInteractable = false;
    return object;
  }
  if (model.chest && coordinateKey(model.chest) === key) {
    return HexObjectFactory.create(
      hoverId(hex),
      model.chestEmpty ? HEXOBJECT_KEYS.CHEST_OPEN : HEXOBJECT_KEYS.CHEST,
    );
  }
  const stack = model.ground.find((entry) => coordinateKey(entry.hex) === key);
  if (!stack) return null;
  return HexObjectFactory.create(hoverId(hex), stack.itemKey as THexobjectKey, {
    quantity: stack.amount,
    ...(stack.token ? { token: stack.token } : {}),
  });
}
