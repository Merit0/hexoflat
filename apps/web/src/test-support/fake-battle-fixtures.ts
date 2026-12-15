import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { serverBattleView } from '@hexoflat/engine/world/battle-world';
import { projectWorldForClient } from '@hexoflat/engine/world/client-projection';
import { serializeWorld } from '@hexoflat/engine/world/server-world';
import { fakeCurrentWorld, fakeHeroId } from './fake-player-server';
import { clientEngagement } from './fake-world-builders';
import { drawnTokenId } from '@hexoflat/engine/boards/token-ids';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken } from '@hexoflat/engine/world/game-boards-test-setup';
import { participantsOf, setHp } from '@hexoflat/engine/battle/participants';

export function fakeEngageSquad(at: { columnIndex: number; rowIndex: number }) {
  const held = fakeCurrentWorld()!;
  const tile = held.map.tiles.find(
    (t) => t.coordinates.columnIndex === at.columnIndex && t.coordinates.rowIndex === at.rowIndex,
  )!;
  putTestToken(
    held.map,
    tile,
    HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.SKELETON_PACK, tile.coordinates),
      HEXOBJECT_KEYS.SKELETON_PACK,
    ),
  );
  held.engagement = {
    squadId: `${at.columnIndex}:${at.rowIndex}:skeleton-pack`,
    squadIds: [`${at.columnIndex}:${at.rowIndex}:skeleton-pack`],
    ambush: false,
    heroAt: { ...held.heroCoordinates! },
    heroIds: [fakeHeroId()],
    startItems: {},
  };
  return clientEngagement(held)!;
}

export function fakeEndBattle(outcome: 'victory' | 'defeat') {
  const battle = fakeCurrentWorld()!.battle!;
  const loser = outcome === 'victory' ? 'enemies' : 'heroes';
  for (const creature of participantsOf(battle)) if (creature.side === loser) setHp(creature, 0);
  battle.outcome = outcome;
  battle.phase = 'ended';
}

export function fakeWorldSnapshot() {
  const current = fakeCurrentWorld();
  return {
    ...(current ? projectWorldForClient(serializeWorld(current), 'PLAYER') : {}),
    battleView: current ? serverBattleView(current) : null,
    serverNowMs: Date.now(),
  };
}
