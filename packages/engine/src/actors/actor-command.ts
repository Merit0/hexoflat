export type Actor = { kind: 'PLAYER'; heroId: string } | { kind: 'AI' } | { kind: 'CROUPIER' };

export interface ActorCommand<A> {
  actor: Actor;
  action: A;
}

export function playerActor(heroId: string): Actor {
  return { kind: 'PLAYER', heroId };
}

export function isPlayer(actor: Actor, heroId: string): boolean {
  return actor.kind === 'PLAYER' && actor.heroId === heroId;
}
