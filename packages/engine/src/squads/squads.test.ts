import { describe, expect, it } from 'vitest';
import { contentKey } from '../content/content-keys';
import { EHexActionType } from '../enums/hex-action-type';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { getToolCapabilities, squadActions } from '../game-resolvers/interactions-resolver';
import type { HexEngineState } from '../commands/apply-command';
import { croupierOf } from '../world/game-boards';
import { findSquad, projectSquads, watchedHexes } from './squad-state';
import { HERO, eventTypes, idAt, moveHero, squadAction, squadWorld } from './squad-test-setup';

const HERO_AT = { columnIndex: 3, rowIndex: 4 };
const SQUAD_AT = { columnIndex: 4, rowIndex: 4 };
const PACK = idAt(HEXOBJECT_KEYS.SKELETON_PACK, SQUAD_AT);
const { ATTACK, SCOUT } = EHexActionType;

function packWorld(extra: Partial<Parameters<typeof squadWorld>[0]> = {}) {
  return squadWorld({
    squads: [{ key: HEXOBJECT_KEYS.SKELETON_PACK, at: SQUAD_AT }],
    hero: HERO_AT,
    ...extra,
  });
}

function heroAt(state: HexEngineState) {
  return state.heroes[HERO].coordinates;
}

function actionsOf(state: HexEngineState, tool: 'hand' | 'sword') {
  const obj = findSquad(state.map, PACK)!.squad;
  return squadActions(getToolCapabilities(tool), obj).map((a) => a.actioType);
}

describe('squads as creature tokens', () => {
  it('REQ-ENC-001: visible only from a revealed hex; count, leader and watcher always; members after SCOUT', () => {
    expect(projectSquads(packWorld({ hidden: [SQUAD_AT] }).map)).toEqual([]);

    const state = packWorld();
    const [view] = projectSquads(state.map);
    expect(view).toMatchObject({
      id: PACK,
      hexobjectKey: HEXOBJECT_KEYS.SKELETON_PACK,
      count: 2,
      leaderKind: 'skeleton-warrior',
      watcher: false,
      scouted: false,
      members: ['skeleton-warrior', null],
    });

    squadAction(state, SCOUT, SQUAD_AT);
    expect(projectSquads(state.map)[0].members).toEqual(['skeleton-warrior', 'skeleton-warrior']);

    const lone = squadWorld({
      squads: [{ key: HEXOBJECT_KEYS.LONE_SKELETON, at: SQUAD_AT }],
      hero: HERO_AT,
    });
    expect(projectSquads(lone.map)[0]).toMatchObject({
      scouted: true,
      members: ['skeleton-warrior'],
    });
  });

  it('the hand offers ATTACK and SCOUT, the sword only ATTACK; SCOUT disappears once scouted', () => {
    const state = packWorld();
    expect(actionsOf(state, 'hand')).toEqual(['ATTACK', 'SCOUT']);
    expect(actionsOf(state, 'sword')).toEqual(['ATTACK']);
    squadAction(state, SCOUT, SQUAD_AT);
    expect(actionsOf(state, 'hand')).toEqual(['ATTACK']);
  });

  it.each([ATTACK, SCOUT])('REQ-ENC-002: %s only from an adjacent hex', (action) => {
    const far = packWorld({ hero: { columnIndex: 1, rowIndex: 4 } });
    expect(squadAction(far, action, SQUAD_AT)).toMatchObject({ reason: 'NOT_ADJACENT' });
  });

  it('REQ-ENC-002: SCOUT twice is refused', () => {
    const state = packWorld();
    const first = squadAction(state, SCOUT, SQUAD_AT);
    expect(first).toMatchObject({ ok: true, events: [{ type: 'SQUAD_SCOUTED' }] });
    expect(squadAction(state, SCOUT, SQUAD_AT)).toMatchObject({ reason: 'ALREADY_SCOUTED' });
  });

  it('REQ-ENC-002: ATTACK opens one engagement and a second ATTACK is refused', () => {
    const state = packWorld();
    expect(squadAction(state, ATTACK, SQUAD_AT)).toMatchObject({
      ok: true,
      events: [{ type: 'BATTLE_REQUESTED', payload: { squadId: PACK, ambush: false } }],
    });
    expect(state.engagement).toMatchObject({ squadId: PACK, ambush: false, heroIds: [HERO] });
    expect(squadAction(state, ATTACK, SQUAD_AT)).toMatchObject({ reason: 'BATTLE_OPEN' });
  });

  it('a squad token blocks movement like any solid object', () => {
    const state = packWorld({ hero: { columnIndex: 2, rowIndex: 4 } });
    expect(eventTypes(moveHero(state, SQUAD_AT))).toEqual(['HERO_MOVE_REJECTED']);
  });
});

describe('squad watcher', () => {
  it('REQ-ENC-004: a move into a watched hex stops there and is an ambush; next to a non-watcher nothing happens', () => {
    const watchAt = idAt(contentKey('archer-watch'), SQUAD_AT);
    const watched = squadWorld({
      squads: [{ key: contentKey('archer-watch'), at: SQUAD_AT }],
      hero: { columnIndex: 1, rowIndex: 4 },
    });
    const { squad } = findSquad(watched.map, watchAt)!;
    croupierOf(watched.map).changeTokenState(watched.map, squad.id, {
      ...squad,
      creature: { ...squad.creature, visionRange: 1 },
    });
    watched.heroes[HERO].heroSteps = 200;
    const seen = moveHero(watched, { columnIndex: 3, rowIndex: 5 });
    expect(eventTypes(seen)).toEqual(['HERO_MOVED', 'AMBUSH', 'BATTLE_REQUESTED']);
    expect(seen[1].payload).toEqual({ squadId: watchAt, squadIds: [watchAt] });
    const stoppedAt = heroAt(watched);
    expect(watchedHexes(watched.map)).toContainEqual(stoppedAt);
    expect(watchedHexes(watched.map)).not.toContainEqual({ columnIndex: 2, rowIndex: 4 });
    const path = (seen[0].payload as { path: unknown[] }).path;
    expect(path[path.length - 1]).toEqual(stoppedAt);
    expect(watched.engagement).toMatchObject({ squadId: watchAt, ambush: true });

    const calm = packWorld({ hero: { columnIndex: 1, rowIndex: 4 } });
    calm.heroes[HERO].heroSteps = 200;
    expect(eventTypes(moveHero(calm, HERO_AT))).toEqual(['HERO_MOVED']);
    expect(calm.engagement).toBeUndefined();
  });
});
