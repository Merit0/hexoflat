import { describe, expect, it } from 'vitest';
import { damageAndCheckBattleEnd } from '../battle/battle-end';
import { battleTokenId } from '../battle/battle-field';
import { projectBattleForViewer } from '../battle/projection';
import { runOf } from '../chests/chest-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { locationDropContext } from '../registry/location-drop-context';
import { getHexNeighbors } from '../utils/hex-utils';
import { answerEffortStep, requestEffortStep } from '../world/effort-world';
import { PLAIN_WALK } from '../world/world-walk-test-setup';
import { stepWorld } from '../world/world-commands';
import { beginBattle, heroBattleCreature, planSquadBattle } from './squad-battle';
import { findSquad, placedSquads } from './squad-state';
import { HERO, eventTypes, idAt, lifecycle, moveHero, squadWorld } from './squad-test-setup';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { sameHex } from '../battle/hex-battle-geom';
import { testGame } from '../world/game-boards-test-setup';
import { createServerWorld, teleportHero } from '../world/hero-presence-test-setup';
import { participantsOf, hpOf, positionOf } from '../battle/participants';
import { reloadedBattle } from '../battle/battle-entry-test-setup';
import { projectSquadEvents } from '../world/client-token-events';
import { coordinateKey } from '../utils/hex-utils';
import { squadBattleId } from './squad-battle';
import { engagedSquads } from './squad-state';

const START = { columnIndex: 1, rowIndex: 4 };
const OVERLAP = { columnIndex: 2, rowIndex: 4 };
const END = { columnIndex: 4, rowIndex: 4 };
const PACK_AT = { columnIndex: 3, rowIndex: 2 };
const LONE_AT = { columnIndex: 3, rowIndex: 6 };
const FAR_AT = { columnIndex: 7, rowIndex: 7 };
const PACK = idAt(HEXOBJECT_KEYS.SKELETON_PACK, PACK_AT);
const LONE = idAt(HEXOBJECT_KEYS.LONE_SKELETON, LONE_AT);
const FAR = idAt(HEXOBJECT_KEYS.SKELETON_PACK, FAR_AT);

function delve() {
  const state = squadWorld({
    hero: START,
    hidden: [PACK_AT, LONE_AT, FAR_AT],
    squads: [
      { key: HEXOBJECT_KEYS.SKELETON_PACK, at: PACK_AT },
      { key: HEXOBJECT_KEYS.LONE_SKELETON, at: LONE_AT },
      { key: HEXOBJECT_KEYS.SKELETON_PACK, at: FAR_AT },
    ],
  });
  for (const { squad } of placedSquads(state.map)) squad.creature.squad.watcher = true;
  state.location = { locationKey: 'cave', boardKind: 'DUNGEON', mapId: 'cave' };
  state.loot!.dropContext = locationDropContext('cave');
  state.heroes[HERO].heroSteps = 200;
  return state;
}

function worldRun(will: number) {
  const world = createServerWorld('cave', 'cave', 'watchers', HERO, NO_GEAR, testGame());
  world.map = delve().map;
  teleportHero(world, { ...START });
  const run = runOf(world);
  run.progress.knowledge.current = will;
  return run;
}

it.skip.each(['cave', 'silesia'] as const)(
  'REQ-DELVE-011 stops at the first overlapping zone even through fog in %s',
  (location) => {
    const state = delve();
    if (location === 'silesia')
      state.location = { locationKey: location, boardKind: 'STATIC', mapId: 'surface' };
    const passive = findSquad(state.map, FAR)!.squad.creature;
    passive.squad.watcher = false;
    passive.visionRange = 20;
    const events = moveHero(state, END);

    expect(eventTypes(events)).toEqual(['HERO_MOVED', 'AMBUSH', 'BATTLE_REQUESTED']);
    expect(events[0].payload).toMatchObject({ path: [START, OVERLAP] });
    expect(events[2].payload).toMatchObject({ squadIds: [PACK, LONE], ambush: true });
    expect(state.engagement).toMatchObject({ squadIds: [PACK, LONE], heroAt: OVERLAP });
    expect(state.heroes[HERO].coordinates).toEqual(OVERLAP);
  },
);

it.skip('REQ-GEN-FOG-13 a fogged ambush announces only an opaque, deterministic battle id', () => {
  const state = delve();
  const events = moveHero(state, END);
  const groups = engagedSquads(state.map, state.engagement!)!;
  expect(groups).toHaveLength(2);
  expect(groups.every(({ tile }) => !tile.isRevealed)).toBe(true);

  const worldSeed = state.loot!.seed;
  const battleId = squadBattleId(worldSeed, groups);
  expect(battleId).toMatch(/^battle:[0-9a-f]{16}$/);
  expect(squadBattleId(worldSeed, groups)).toBe(battleId);
  expect(squadBattleId(`another:${worldSeed}`, groups)).not.toBe(battleId);
  expect(battleId).not.toContain(state.location!.mapId);
  for (const { squad, tile } of groups) {
    expect(battleId).not.toContain(squad.id);
    expect(battleId).not.toContain(coordinateKey(tile.coordinates));
  }

  expect(projectSquadEvents(events.slice(1), { battleId, visibleSquadIds: [] })).toEqual([
    { type: 'AMBUSH', payload: { battleId } },
    { type: 'BATTLE_REQUESTED', payload: { battleId } },
  ]);
});

describe('REQ-DELVE-011', () => {
  it.skip('opens the same single engagement on a paid or effort step', () => {
    const paidRun = worldRun(2);
    const effortRun = worldRun(0);
    const issued = requestEffortStep(effortRun, OVERLAP);
    if (!issued.ok) throw new Error(issued.code);
    const { challengeId, answer } = issued.progress.effort!.open!;
    const paid = stepWorld(paidRun, OVERLAP);
    const effort = answerEffortStep(
      { ...effortRun, ...issued },
      { challengeId, answer },
      PLAIN_WALK,
    );
    if (!paid.ok || !effort.ok) throw new Error('Expected both steps to move');

    expect(effort.world.engagement).toMatchObject({ squadIds: [PACK, LONE] });
    expect(effort.world.engagement).toEqual(paid.world.engagement);
    expect(effort.world.heroCoordinates).toEqual(OVERLAP);
    expect(eventTypes(effort.events)).toEqual(['HERO_MOVED', 'AMBUSH', 'BATTLE_REQUESTED']);
    expect(effort.progress.knowledge.current).toBe(0);
    expect(stepWorld({ ...paidRun, ...paid }, START)).toMatchObject({
      ok: false,
      code: 'BATTLE_OPEN',
    });
    expect(requestEffortStep({ ...effortRun, ...effort }, START)).toMatchObject({
      ok: false,
      code: 'BATTLE_OPEN',
    });
  });

  it.skip('deploys all the ambushing enemies, then creates their graves and removes their tokens', () => {
    const state = delve();
    moveHero(state, END);
    lifecycle(state, {
      kind: 'start',
      heroes: [
        heroBattleCreature({
          id: HERO,
          hearts: 3,
          weapon: null,
          shield: null,
          bag: [],
        }),
      ],
    });
    const battle = state.battle!;
    const enemies = participantsOf(battle).filter(({ side }) => side === 'enemies');
    expect(enemies).toHaveLength(3);
    expect(new Set(enemies.map(({ id }) => id)).size).toBe(3);
    for (const enemy of enemies) damageAndCheckBattleEnd(battle, enemy, hpOf(enemy));
    expect(battle.collect?.graves).toHaveLength(3);

    const events = lifecycle(state, { kind: 'close' });
    expect(
      events.filter(({ type }) => type === 'SQUAD_DEFEATED').map(({ payload }) => payload),
    ).toEqual([{ squadId: PACK }, { squadId: LONE }]);
    expect(findSquad(state.map, PACK)).toBeNull();
    expect(findSquad(state.map, LONE)).toBeNull();
    expect(findSquad(state.map, FAR)).not.toBeNull();
  });

  it.skip('keeps the boss tier on its own squad in a three-squad battle', () => {
    const { BONE_COURT, LONE_SKELETON, SKELETON_PACK } = HEXOBJECT_KEYS;
    const state = squadWorld({
      hero: START,
      squads: [
        { key: BONE_COURT, at: PACK_AT },
        { key: SKELETON_PACK, at: LONE_AT },
        { key: LONE_SKELETON, at: END },
      ],
    });
    for (const { squad } of placedSquads(state.map)) squad.creature.squad.watcher = true;
    state.location = { locationKey: 'cave', boardKind: 'DUNGEON', mapId: 'cave' };
    state.loot!.dropContext = { ...locationDropContext('cave'), mapTier: 2 };
    moveHero(state, OVERLAP);
    expect(state.engagement?.squadIds).toHaveLength(3);
    const heroes = [
      heroBattleCreature({ id: HERO, hearts: 3, weapon: null, shield: null, bag: [] }),
    ];
    const boss = findSquad(state.map, idAt(BONE_COURT, PACK_AT))!.squad;
    for (let attempt = 0; attempt < 70; attempt++) {
      boss.creature.attempts = attempt;
      for (const heroAt of getHexNeighbors(PACK_AT)) {
        const plan = planSquadBattle(
          state.map,
          { ...state.engagement!, heroAt },
          heroes,
          state.loot!.seed,
        );
        expect(plan.deployment.setup.creatures.length, plan.battleId).toBe(7);
      }
    }
    boss.creature.attempts = 0;
    const started = beginBattle(state, heroes, undefined, (key) => (key === BONE_COURT ? 3 : null));
    expect(started.ok).toBe(true);
    const battle = reloadedBattle(state.battle!);
    expect(battle.dropContext?.mapTier).toBe(2);
    expect(battle.enemyLootTiers).toEqual({
      [battleTokenId(battle.id, 1)]: 3,
      [battleTokenId(battle.id, 2)]: 3,
      [battleTokenId(battle.id, 3)]: 3,
    });
    expect(projectBattleForViewer(battle, 'heroes')).not.toHaveProperty('enemyLootTiers');
    const enemies = participantsOf(battle).filter(({ side }) => side === 'enemies');
    expect(enemies).toHaveLength(6);
    battle.uniqueDropOverride = { chanceBp: 10_000 };
    for (const enemy of enemies) damageAndCheckBattleEnd(battle, enemy, hpOf(enemy));
    expect(battle.collect?.graves).toHaveLength(6);
    const bossGrave = battle.collect?.graves.find(({ hex }) =>
      sameHex(hex, positionOf(battle, enemies[0])),
    );
    const items = bossGrave?.container?.contents?.flat() ?? [];
    expect(items.find(({ token }) => token?.uniqueKey === 'lantern-eater')?.token?.mapTier).toBe(3);
  });
});
