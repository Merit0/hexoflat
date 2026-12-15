import { EHexCollision, type THexobject } from '../abstraction/hexobject-abstraction';
import { CONTENT } from '../content/content-map';
import { standOverride } from './stand-override';

export type StandingActor = 'PLAYER' | 'AI';

export interface StandCell {
  hexobject?: THexobject | null;
  hiddenObject?: THexobject | null;
}

export function tokenTypeLetsActorStand(token: THexobject): boolean {
  if (token.collision === EHexCollision.SOLID) return false;
  return CONTENT[token.hexobjectKey]?.actorStands !== false;
}

export function actorMayStandOn(token: THexobject, actor: StandingActor): boolean {
  if (token.battleParticipant?.killed) return false;
  return standOverride(token, actor) ?? tokenTypeLetsActorStand(token);
}

export function canActorStand(cell: StandCell, actor: StandingActor): boolean {
  return [cell.hexobject ?? null, cell.hiddenObject ?? null].every(
    (token) => token === null || actorMayStandOn(token, actor),
  );
}
