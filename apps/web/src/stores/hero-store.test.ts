import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { isEnterableTile } from '@hexoflat/engine/hero-movement/move-planner';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { fixtureTokenId } from '@hexoflat/engine/world/token-ids-test-setup';
import { putTestToken } from '@hexoflat/engine/world/game-boards-test-setup';
import { i18n } from '@/i18n';
import { PlayerSocket } from '@/services/player/player-socket';
import { refusedStep } from '@/services/world/served-world';
import { fakeStoredWorldOf, sentCommands } from '@/test-support/fake-player-server';
import { fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { useHeroStore } from './hero-store';
import { useHeroToolStore } from './hero-tool-store';
import { useWorldMapStore } from './world-map-store';
import { heroCellOf } from '@hexoflat/engine/world/hero-presence';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);

function standInSilesia() {
  const hero = useHeroStore();
  const world = useWorldMapStore();
  hero.hero.id = 'hero-1';
  seedFakeSession(hero.hero.id);
  hero.loadKnowledge();
  fakeStandIn('silesia');
  world.loadLocationMap('silesia');
  const held = fakeStoredWorldOf('silesia')!;
  const from = heroCellOf(held)!;
  const target = getHexNeighbors(from).find((at) => isEnterableTile(held.map, at))!;
  return { hero, world, held, from, target };
}

describe('moveHeroTo', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setActivePinia(createPinia());
    localStorage.clear();
  });

  it('REQ-WB-1e sends one command and uses the confirmed coordinates', async () => {
    const { hero, world, from, target } = standInSilesia();
    const socket = new PlayerSocket();
    const send = socket.sendWorld.bind(socket);
    vi.spyOn(PlayerSocket.prototype, 'sendWorld').mockImplementationOnce(async (envelope) => {
      const result = await send(envelope);
      return { ...result, hero: { ...result.hero!, coordinates: from }, reach: [] };
    });

    expect(await hero.moveHeroTo(target)).toBe(true);

    expect(sentCommands.map(({ command }) => command)).toEqual([
      {
        type: 'WORLD_MOVE_TO',
        payload: { heroId: 'hero-1', expectedMapId: world.currentMapId, target },
      },
    ]);
    expect(world.snapshot?.heroCoordinates).toEqual(target);
    expect(hero.heroCoordinates).toBe(world.snapshot?.heroCoordinates);
    expect(hero.hero.heroSteps).toBe(1);
  });

  it('REQ-WB-1f applies the server position after KNOWLEDGE(step)', async () => {
    const { hero, world, target } = standInSilesia();

    expect(await hero.knowledgeAction({ kind: 'step', target })).toBe(true);

    expect(world.snapshot?.heroCoordinates).toEqual(target);
  });

  it('REQ-WB-1e removes fog from cells revealed by a step', async () => {
    const { hero, world, target } = standInSilesia();
    const before = new Set(
      world
        .snapshot!.cells.filter((cell) => cell.kind === 'hidden')
        .map((cell) => coordinateKey(cell.coordinates)),
    );

    await hero.moveHeroTo(target);

    expect(
      world.snapshot!.cells.filter(
        (cell) => cell.kind === 'revealed' && before.has(coordinateKey(cell.coordinates)),
      ),
    ).not.toHaveLength(0);
  });

  it.each(['en', 'uk'] as const)('REQ-WB-1e displays a step refusal in %s', async (locale) => {
    const { hero, world, from } = standInSilesia();
    i18n.global.locale.value = locale;

    expect(await hero.moveHeroTo(from)).toBe(false);

    expect(sentCommands.map(({ command }) => command.type)).toEqual(['WORLD_MOVE_TO']);
    expect(hero.heroCoordinates).toEqual(from);
    expect(world.snapshot?.heroCoordinates).toEqual(from);
    expect(useHeroToolStore().actionMessage).toBe(
      i18n.global.t('moveBlocked.refusedWithCode', { code: 'INVALID_TARGET' }),
    );
  });

  it('REQ-WB-1e displays the server refusal for an occupied hex', async () => {
    const { hero, held, from, target } = standInSilesia();
    const tile = held.map.cells.find(
      (cell) => coordinateKey(cell.coordinates) === coordinateKey(target),
    )!;
    const key = HEXOBJECT_KEYS.TREE;
    putTestToken(held.map, tile, HexObjectFactory.create(fixtureTokenId(key, target), key));

    expect(await hero.moveHeroTo(target)).toBe(false);

    expect(hero.heroCoordinates).toEqual(from);
    expect(useHeroToolStore().actionMessage).toBe(
      i18n.global.t('moveBlocked.refusedWithCode', { code: 'NO_ROUTE' }),
    );
  });

  it('REQ-WB-1e leaves an in-flight move in control', async () => {
    const { hero, target } = standInSilesia();
    hero.isHeroMoving = true;

    expect(await hero.moveHeroTo(target)).toBe(false);

    expect(sentCommands).toHaveLength(0);
  });

  it.each(['en', 'uk'] as const)(
    'REQ-WB-1e shows an unmapped refusal with its code in %s',
    async (locale) => {
      const { hero, world, from, target } = standInSilesia();
      i18n.global.locale.value = locale;
      vi.spyOn(world, 'stepOnServer').mockResolvedValueOnce(refusedStep('QUEST_OPEN'));

      expect(await hero.moveHeroTo(target)).toBe(false);

      expect(hero.heroCoordinates).toEqual(from);
      expect(useHeroToolStore().actionMessage).toBe(
        i18n.global.t('moveBlocked.refusedWithCode', { code: 'QUEST_OPEN' }),
      );
    },
  );
});
