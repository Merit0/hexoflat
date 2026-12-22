import { EHexCollision, type THexobject } from '../abstraction/hexobject-abstraction';
import { CONTENT } from '../content/content-map';
import { standOverride } from './stand-override';

export type StandingActor = 'PLAYER' | 'AI';

export function tokenTypeLetsActorStand(token: THexobject): boolean {
  if (token.collision === EHexCollision.SOLID) return false;
  return CONTENT[token.hexobjectKey]?.actorStands !== false;
}

export function actorMayStandOn(token: THexobject, actor: StandingActor): boolean {
  return standOverride(token, actor) ?? tokenTypeLetsActorStand(token);
}
