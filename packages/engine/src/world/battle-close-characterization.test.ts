import { GameBoards } from './game-boards';
import { liftHero } from './hero-presence';
import { restoreTestWorldBattle } from './battle-world-test-setup';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { creatureById } from '../battle/battle-board';
import { applyBattleFixture } from '../battle/battle-fixtures';
import type { BattleState } from '../battle/battle-state';
import {
  battleWith,
  enemyTurn,
  eventTypes,
  giveTurn,
  hero,
  heroDoes,
  rejectionOf,
  skeleton,
} from '../battle/battle-test-setup';
import { BATTLE_RULES } from '../battle/battle-content';
import { projectBattleForViewer } from '../battle/projection';
import { EHexActionType } from '../enums/hex-action-type';
import { emptyInventoryState, mintItem, type InventoryState } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { findSquad } from '../squads/squad-state';
import { HERO, hexAction, idAt, squadWorld } from '../squads/squad-test-setup';
import {
  battleWorld,
  createServerWorld,
  deserializeWorld,
  serializeWorld,
  type BattleWorldOutcome,
  type ServerWorld,
  type TravelRun,
} from './index';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { adoptDelveTokenIds } from './delve-token-ids';
import { hexInDirection } from '../battle/hex-battle-geom';
import { testGame } from './game-boards-test-setup';
import { tokenOn } from './token-commands';
import {
  setHp,
  participantsOf,
  hpOf,
  positionOf,
  moveParticipant,
  fieldOf,
} from '../battle/participants';

const OFF = { ...BATTLE_RULES, graveLootEnabled: false };
const HERO_AT = { columnIndex: 3, rowIndex: 4 };
const SQUAD_AT = { columnIndex: 4, rowIndex: 4 };
const PACK = idAt(HEXOBJECT_KEYS.SKELETON_PACK, SQUAD_AT);

function inventory(): InventoryState {
  const inv = emptyInventoryState(HERO);
  inv.equip.weapon = mintItem(inv, HEXOBJECT_KEYS.SWORD, 1);
  inv.equip.shield = mintItem(inv, HEXOBJECT_KEYS.SHIELD, 1);
  return inv;
}

function engaged(): TravelRun {
  const state = squadWorld({
    squads: [{ key: HEXOBJECT_KEYS.SKELETON_PACK, at: SQUAD_AT }],
    hero: HERO_AT,
  });
  hexAction(state, EHexActionType.ATTACK, SQUAD_AT);
  const world: ServerWorld = {
    locationKey: 'cave',
    mapId: 'map-1',
    owner: 'VISIT',
    map: state.map,
    descriptor: null,
    heroCoordinates: { ...HERO_AT },
    worldSeed: 'seed-1',
    engagement: state.engagement ?? null,
    battle: null,
  };
  const game = GameBoards.ofBoard(state.map);
  const camp = createServerWorld('camping', 'fresh-camp', 'expedition', HERO, NO_GEAR, game);
  liftHero(camp, HERO);
  return {
    world,
    progress: emptyProgressState(HERO),
    inventory: inventory(),
    heroId: HERO,
    now: 10_000,
    loadStored: (key) => (key === 'camping' ? camp : null),
    loadById: () => null,
    create: (key) => createServerWorld(key, `fresh-${key}`, 'expedition', HERO, NO_GEAR, game),
    game,
  };
}

function ok(outcome: BattleWorldOutcome) {
  if (!outcome.ok) throw new Error(`refused: ${outcome.code}`);
  return outcome;
}

function startedRun(): TravelRun {
  const run = engaged();
  const started = ok(battleWorld(run, { kind: 'start', heroId: HERO }, OFF));
  return { ...run, world: started.world, progress: started.progress, inventory: started.inventory };
}

function ended(run: TravelRun, outcome: 'victory' | 'defeat'): TravelRun {
  const world = {
    ...run.world,
    battle: applyBattleFixture(run.world.battle!, { kind: 'finish', outcome }),
  };
  return { ...run, world };
}

function duel(): BattleState {
  const state = battleWith([
    hero({ columnIndex: 9, rowIndex: 8 }),
    skeleton('s1', { columnIndex: 10, rowIndex: 8 }),
  ]);
  delete state.lootEnabled;
  delete state.fallen;
  return giveTurn(state, ['hero', 's1']);
}

describe('REQ-LOOT-071 characterization: a won battle without grave loot', () => {
  it('ends at once, leaves no grave data and refuses every later action with BATTLE_ENDED', () => {
    const start = duel();
    setHp(participantsOf(start)[1], 2);
    const struck = heroDoes(start, { kind: 'strike', targetId: 's1', hand: 'right' });
    expect(struck.battle.phase).toBe('ended');
    expect(struck.battle.outcome).toBe('victory');
    expect(eventTypes(struck.events)).toContain('BATTLE_ENDED');
    expect(struck.battle).not.toHaveProperty('collect');
    expect(struck.battle).not.toHaveProperty('lootEnabled');
    expect(struck.battle).not.toHaveProperty('fallen');
    for (const action of [
      { kind: 'move', hex: { columnIndex: 9, rowIndex: 9 } },
      { kind: 'end-turn' },
      { kind: 'undo-step' },
    ] as const) {
      expect(rejectionOf(heroDoes(struck.battle, action).events)).toBe('BATTLE_ENDED');
    }
    expect(rejectionOf(enemyTurn(struck.battle).events)).toBe('BATTLE_ENDED');
  });

  it('keeps the dead creature in the list with zero hearts and treats its hex as free', () => {
    const start = duel();
    setHp(participantsOf(start)[1], 2);
    const { battle } = heroDoes(start, { kind: 'strike', targetId: 's1', hand: 'right' });
    expect(hpOf(creatureById(battle, 's1')!)).toBe(0);
    expect(positionOf(battle, creatureById(battle, 's1')!)).toEqual({
      columnIndex: 10,
      rowIndex: 8,
    });
  });
});

describe('REQ-LOOT-072 characterization: a lost battle', () => {
  it('ends with a defeat and never opens a collection phase', () => {
    const start = giveTurn(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }, { hp: 1 }),
        skeleton('s1', { columnIndex: 10, rowIndex: 8 }),
      ]),
      ['s1', 'hero'],
    );
    const enemy = enemyTurn(start);
    const done = heroDoes(enemy.battle, { kind: 'take-hit' });
    expect(done.battle.outcome).toBe('defeat');
    expect(done.battle.phase).toBe('ended');
    expect(done.battle).not.toHaveProperty('collect');
    expect(
      rejectionOf(
        heroDoes(done.battle, { kind: 'move', hex: { columnIndex: 9, rowIndex: 9 } }).events,
      ),
    ).toBe('BATTLE_ENDED');
  });
});

describe('REQ-LOOT-073 characterization: WORLD_BATTLE close after a victory', () => {
  it('removes the squad token, frees its hex, counts the kills and clears the battle', () => {
    const run = ended(startedRun(), 'victory');
    expect(findSquad(run.world.map, PACK)).not.toBeNull();
    const closed = ok(battleWorld({ ...run, now: 20_000 }, { kind: 'close', heroId: HERO }, OFF));
    expect(closed.world.battle).toBeNull();
    expect(closed.world.engagement).toBeNull();
    expect(findSquad(closed.world.map, PACK)).toBeNull();
    const tile = closed.world.map.tiles.find(
      (t) => t.coordinates.columnIndex === 4 && t.coordinates.rowIndex === 4,
    )!;
    expect(tokenOn(closed.world.map, tile)).toBeNull();
    const types = closed.events.map((event) => event.type);
    expect(types).toContain('SQUAD_DEFEATED');
    expect(types).toContain('BATTLE_CLOSED');
    const payload = closed.events.find((event) => event.type === 'BATTLE_CLOSED')!.payload as {
      outcome: string;
      kills: number;
    };
    expect(payload.outcome).toBe('victory');
    expect(payload.kills).toBe(2);
    expect(closed.progress.kills).toBe(2);
    expect(closed.respawn).toBeNull();
    expect(closed.steps.at(-1)!.battle).toBeNull();
  });

  it('is accepted whatever hex the hero stands on and refuses a battle that has not ended', () => {
    const run = startedRun();
    const early = battleWorld({ ...run, now: 20_000 }, { kind: 'close', heroId: HERO }, OFF);
    expect(early.ok).toBe(false);
    if (!early.ok) expect(early.code).toBe('BATTLE_NOT_ENDED');
    const won = ended(run, 'victory');
    const hero = participantsOf(won.world.battle!).find((c) => c.side === 'heroes')!;
    moveParticipant(
      won.world.battle!,
      hero,
      hexInDirection(positionOf(won.world.battle!, hero), 0),
    );
    expect(battleWorld({ ...won, now: 20_000 }, { kind: 'close', heroId: HERO }, OFF).ok).toBe(
      true,
    );
  });
});

describe('REQ-LOOT-074 characterization: WORLD_BATTLE close after a defeat', () => {
  it('sends the hero to the camp with a fresh dungeon and keeps the squad token', () => {
    const run = ended(startedRun(), 'defeat');
    const closed = ok(battleWorld({ ...run, now: 20_000 }, { kind: 'close', heroId: HERO }, OFF));
    expect(closed.respawn).not.toBeNull();
    expect(closed.respawn!.destination.locationKey).toBe('camping');
    expect(closed.progress.kills).toBe(0);
    expect(closed.events.map((event) => event.type)).toContain('HERO_RESPAWNED');
  });
});

describe('REQ-LOOT-075 characterization: restoring a battle session', () => {
  it('projects an ended victory with its public dimension and no secrets', () => {
    const run = ended(startedRun(), 'victory');
    const view = projectBattleForViewer(run.world.battle!, 'heroes');
    expect(view.phase).toBe('ended');
    expect(view.outcome).toBe('victory');
    expect(view.dimension).toBe('underworld');
    expect(Object.keys(view).sort()).toEqual([
      'activeId',
      'advantage',
      'creatures',
      'dimension',
      'draws',
      'field',
      'id',
      'order',
      'outcome',
      'pending',
      'phase',
      'placedShields',
      'placement',
      'reaction',
      'round',
      'shieldsRaised',
      'stance',
      'strikeSeq',
      'struckHands',
      'taskSeq',
      'turnIndex',
      'turnWill',
      'undo',
      'viewer',
    ]);
    const text = JSON.stringify(view);
    expect(text).not.toContain(run.world.battle!.seed);
  });

  it('survives a save and load of the world with the battle unchanged', () => {
    const run = ended(startedRun(), 'victory');
    adoptDelveTokenIds(run.world);
    const restored = restoreTestWorldBattle(
      run.world,
      deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(run.world))), 0, testGame()),
    );
    expect(restored.battle).toEqual(run.world.battle);
    expect(restored.engagement).toEqual(run.world.engagement);
  });
});

describe('REQ-BT-10 the battle board lives only as long as its battle', () => {
  it.each(['victory', 'defeat'] as const)(
    'REQ-BT-10 closing after a %s takes the battle board away',
    (outcome) => {
      const run = startedRun();
      expect(fieldOf(run.world.battle!).tokens.length).toBeGreaterThan(0);
      const closed = ok(
        battleWorld({ ...ended(run, outcome), now: 20_000 }, { kind: 'close', heroId: HERO }, OFF),
      );
      const worlds = [closed.world, ...(closed.respawn ? [closed.respawn.destination] : [])];
      for (const world of worlds) {
        expect(world.battle).toBeNull();
        expect(world.owner).not.toBe('BATTLE');
        expect(JSON.stringify(serializeWorld(world))).not.toContain('"field"');
      }
    },
  );
});
