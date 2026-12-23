import { EHexCollision, type THexobject } from '../abstraction/hexobject-abstraction';
import { CONTENT } from '../content/content-map';
import type { StandingActor } from './cell-entry';
import { standOverride } from './stand-override';

export function occupiesCell(token: THexobject): boolean {
  return CONTENT[token.hexobjectKey]?.occupiesCell !== false;
}

export function tokenTypeLetsActorStand(token: THexobject): boolean {
  if (token.collision === EHexCollision.SOLID) return false;
  return CONTENT[token.hexobjectKey]?.actorStands !== false;
}

export function actorMayStandOn(token: THexobject, actor: StandingActor): boolean {
  return standOverride(token, actor) ?? tokenTypeLetsActorStand(token);
}
