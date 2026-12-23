import type { HeroSnapshot, PlayerEnvelope } from '@/services/player/player-socket';

export function createFakePlayerSocketModule<PlayerReply, WorldReply>(
  snapshot: () => HeroSnapshot,
  handle: (envelope: PlayerEnvelope) => PlayerReply,
  handleWorld: (envelope: PlayerEnvelope) => WorldReply,
) {
  class PlayerSocketError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  class PlayerSocket {
    connected = true;
    onTakenOver() {}
    connect() {
      return Promise.resolve();
    }
    subscribe() {
      return Promise.resolve(snapshot());
    }
    send(envelope: PlayerEnvelope) {
      return Promise.resolve(handle(envelope));
    }
    sendWorld(envelope: PlayerEnvelope) {
      return Promise.resolve(handleWorld(envelope));
    }
    close() {}
  }
  return { PlayerSocket, PlayerSocketError };
}

export const fakeWorldBase = (commandId: string) => ({
  commandId,
  revealed: [],
  effects: [],
  events: [],
});

export function fakeWorldRefusal(
  commandId: string,
  code: string,
  aggregates: HeroSnapshot['aggregates'],
) {
  return {
    ...fakeWorldBase(commandId),
    result: code === 'REVISION_CONFLICT' ? ('conflict' as const) : ('rejected' as const),
    code,
    hero: null,
    aggregates,
  };
}
