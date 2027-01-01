import type { THexobject } from '../abstraction/hexobject-abstraction';
import { getMeta } from '../content/content-accessors';
import type { ActionDestination } from '../content/content-schema';
import { EHexActionType } from '../enums/hex-action-type';

export function objectActionDestination(
  object: Pick<THexobject, 'hexobjectKey'> | null | undefined,
  action: EHexActionType,
): ActionDestination | null {
  if (!object) return null;
  const meta = getMeta(object.hexobjectKey);
  const destination = meta.actions?.[action]?.destination;
  return destination ?? (action === EHexActionType.ENTER ? (meta.enter ?? null) : null);
}

export function objectDestinationAction(
  object: THexobject | null | undefined,
  type: ActionDestination['type'],
): EHexActionType | null {
  return (
    Object.values(EHexActionType).find(
      (action) => objectActionDestination(object, action)?.type === type,
    ) ?? null
  );
}
