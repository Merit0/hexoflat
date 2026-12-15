export type ActorKind = 'CROUPIER' | 'PLAYER' | 'AI';

export type Actor = { kind: 'PLAYER'; heroId: string } | { kind: 'AI' } | { kind: 'CROUPIER' };

export interface ActorCommand<A> {
  actor: Actor;
  action: A;
}

export const AI_ACTOR: Actor = { kind: 'AI' };

export const CROUPIER_ACTOR: Actor = { kind: 'CROUPIER' };

export function playerActor(heroId: string): Actor {
  return { kind: 'PLAYER', heroId };
}

export function isPlayer(actor: Actor, heroId: string): boolean {
  return actor.kind === 'PLAYER' && actor.heroId === heroId;
}
