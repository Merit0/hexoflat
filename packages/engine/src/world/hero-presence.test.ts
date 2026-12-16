import { describe, expect, it } from 'vitest';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { freeBeside, game, HERO, inside, standBeside } from './delve-world-test-setup';
import { GameBoards } from './game-boards';
import { returnHexOf, standHeroAt } from './hero-presence';
import { heroTileOn } from './hero-presence-test-setup';
import type { HeroLanding } from './journey-matrix-test-setup';
import { JOURNEY_SCENARIOS } from './journey-scenarios-test-setup';
import type { ServerWorld } from './server-world';
import type { TokenEvent } from './token-events';
import { travelWorld } from './travel';
import { stepWorld } from './world-commands';
import { testGame } from './game-boards-test-setup';

function landingsOf(play: () => { table: { landings?: HeroLanding[] } }): HeroLanding[] {
  const { landings } = play().table;
  expect(landings?.length).toBeGreaterThan(0);
  return landings!;
}

const heroEvents = (world: ServerWorld): TokenEvent[] =>
  GameBoards.ofBoard(world.map)
    .tokenEvents.drain()
    .filter(({ payload }) => payload.tokenId === HERO);

function heroMoves(world: ServerWorld) {
  return heroEvents(world).map((event) => {
    switch (event.type) {
      case 'TOKEN_MOVED':
        return { type: event.type, actor: event.payload.actor, to: event.payload.to };
      case 'TOKEN_STATE_CHANGED':
        return { type: event.type, actor: event.payload.actor };
      default:
        return {
          type: event.type,
          actor: event.payload.actor,
          layer: event.payload.layer,
          at: event.payload.at,
        };
    }
  });
}

describe('REQ-HERO-01 every board change of the REQ-JR-01 matrix carries the one hero token', () => {
  for (const { name, play } of JOURNEY_SCENARIOS)
    it.skip(`REQ-HERO-01 ${name}`, () => {
      let previous: THexobject | null = null;
      for (const { path, via, instance, standing, cell, expected, leftSource } of landingsOf(
        play,
      )) {
        expect(instance, path).not.toBeNull();
        expect(standing, path).toBe(instance);
        expect(instance!.id, path).toBe(HERO);
        expect(cell, path).toBe(expected);
        if (leftSource !== null) expect(leftSource, path).toBe(true);
        if (previous && via !== 'RELOAD' && via !== 'LOST') expect(instance, path).toBe(previous);
        previous = instance;
      }
    });

  it.skip('REQ-HERO-01 in one game the hero changes boards as the same object and id', () => {
    const { run, docs } = game();
    const shared = testGame();
    for (const world of docs.values()) shared.load(world);
    standHeroAt(run.world, returnHexOf(run.world));
    const hero = shared.tokenById(HERO)!;
    expect(shared.placedOn(HERO)).toBe('silesia-1');
    const out = travelWorld(run, {
      kind: 'gate',
      coordinates: standBeside(run.world, HEXOBJECT_KEYS.CAMPING_ENTRANCE),
    });
    if (!out.ok) throw new Error(out.code);
    expect(shared.placedOn(HERO)).toBe('camping-1');
    expect(shared.tokenById(HERO)).toBe(hero);
    expect(hero.id).toBe(HERO);
    expect(heroTileOn(out.departed.map, HERO)).toBeNull();
    expect(coordinateKey(heroTileOn(out.destination.map, HERO)!.coordinates)).toBe(
      coordinateKey(out.progress.presence!.coordinates),
    );
  });
});

describe('REQ-HERO-03 presence and the journey read from the hero token', () => {
  for (const { name, play } of JOURNEY_SCENARIOS)
    it.skip(`REQ-HERO-03 ${name}`, () => {
      for (const { path, presence, journey } of landingsOf(play)) {
        expect(presence.token, path).toEqual(presence.stored);
        expect(journey.token, path).toEqual(journey.stored);
      }
    });
});

describe('REQ-HERO-05 the hero token moves by player steps and croupier transfers', () => {
  it.skip('REQ-HERO-05 a step is one TOKEN_MOVED by the player on the ACTOR layer', () => {
    const { run } = inside();
    run.progress.knowledge.current = 50;
    heroEvents(run.world);
    const target = freeBeside(run.world).coordinates;
    const out = stepWorld(run, target);
    if (!out.ok) throw new Error(out.code);
    expect(heroMoves(run.world)).toEqual([
      { type: 'TOKEN_MOVED', actor: 'PLAYER', to: { layer: 'ACTOR', at: target } },
    ]);
  });

  it.skip('REQ-HERO-05 a refused step moves no token', () => {
    const { run } = inside();
    run.progress.knowledge.current = 50;
    standHeroAt(run.world, returnHexOf(run.world));
    heroEvents(run.world);
    const out = stepWorld(run, run.world.heroCoordinates!);
    expect(out.ok).toBe(false);
    expect(heroMoves(run.world)).toEqual([]);
  });

  it.skip('REQ-HERO-05 a board change is one croupier TOKEN_REMOVED and one TOKEN_PLACED', () => {
    const { run } = game();
    standHeroAt(run.world, returnHexOf(run.world));
    const gate = standBeside(run.world, HEXOBJECT_KEYS.CAMPING_ENTRANCE);
    const gateSide = { ...run.world.heroCoordinates! };
    heroEvents(run.world);
    const out = travelWorld(run, { kind: 'gate', coordinates: gate });
    if (!out.ok) throw new Error(out.code);
    expect(heroMoves(out.departed)).toEqual([
      { type: 'TOKEN_REMOVED', actor: 'CROUPIER', layer: 'ACTOR', at: gateSide },
    ]);
    expect(heroMoves(out.destination)).toEqual([
      {
        type: 'TOKEN_PLACED',
        actor: 'CROUPIER',
        layer: 'ACTOR',
        at: out.progress.presence!.coordinates,
      },
    ]);
  });
});
