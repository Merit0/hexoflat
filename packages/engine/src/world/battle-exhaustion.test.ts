import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { creatureById } from '../battle/battle-board';
import { delveProfileOf } from '../content/delves';
import { emptyDelves, openDelve } from '../delves/delve-record';
import { EHexActionType } from '../enums/hex-action-type';
import { emptyInventoryState, mintItem } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { HERO, hexAction, squadWorld } from '../squads/squad-test-setup';
import { battleWorld, type BattleWorldOutcome } from './battle-world';
import { isExhausted } from './exhaustion';
import { createServerWorld } from './server-world';
import type { TravelRun } from './travel-types';

const HERO_AT = { columnIndex: 3, rowIndex: 4 };
const SQUAD_AT = { columnIndex: 4, rowIndex: 4 };
const ENTRANCE = 'silesia.10-3';

function ok(outcome: BattleWorldOutcome) {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome;
}

function endedBattle(outcome: 'victory' | 'defeat'): TravelRun {
  const state = squadWorld({
    squads: [{ key: HEXOBJECT_KEYS.SKELETON_PACK, at: SQUAD_AT }],
    hero: HERO_AT,
  });
  hexAction(state, EHexActionType.ATTACK, SQUAD_AT);
  const { delves, record } = openDelve(emptyDelves(), {
    heroId: HERO,
    entranceId: ENTRANCE,
    secret: 'secret',
    profile: delveProfileOf('silesia-cave-north'),
  });
  const inventory = emptyInventoryState(HERO);
  inventory.equip.weapon = mintItem(inventory, HEXOBJECT_KEYS.SWORD, 1);
  const run: TravelRun = {
    world: {
      locationKey: 'cave',
      mapId: record.levels[0].mapId,
      map: state.map,
      descriptor: null,
      heroCoordinates: { ...HERO_AT },
      worldSeed: 'seed-1',
      engagement: state.engagement ?? null,
      battle: null,
    },
    progress: { ...emptyProgressState(HERO), delves },
    inventory,
    heroId: HERO,
    now: 10_000,
    loadStored: () => null,
    loadById: () => null,
    create: (key) => createServerWorld(key, `fresh-${key}`, 'expedition', HERO),
  };
  const started = ok(battleWorld(run, { kind: 'start', heroId: HERO }));
  const battle = structuredClone(started.world.battle!);
  if (outcome === 'defeat') creatureById(battle, HERO)!.hp = 0;
  else for (const creature of battle.creatures) if (creature.side === 'enemies') creature.hp = 0;
  battle.outcome = outcome;
  battle.phase = 'ended';
  const progress = structuredClone(started.progress);
  progress.knowledge.current = 0;
  return {
    ...run,
    world: { ...started.world, battle },
    progress,
    inventory: started.inventory,
  };
}

function closing(outcome: 'victory' | 'defeat') {
  const run = endedBattle(outcome);
  expect(isExhausted(run.world, run.progress)).toBe(false);
  const hearts = run.progress.health.current;
  const out = ok(battleWorld(run, { kind: 'close', heroId: HERO }));
  const closed = out.events.filter(({ type }) => type === 'DELVE_CLOSED');
  expect(closed).toHaveLength(1);
  expect(out.respawn?.destination.locationKey).toBe('camping');
  expect(out.progress.delves?.records[ENTRANCE].status).toBe('CLOSED');
  return { out, hearts, reason: (closed[0].payload as { reason: string }).reason };
}

describe('REQ-DELVE-020 a battle that ends with zero Will', () => {
  it('REQ-DELVE-020 a victory exhausts the hero only when the battle is closed', () => {
    const { out, hearts, reason } = closing('victory');
    expect(reason).toBe('EXHAUSTED');
    expect(out.progress.health.current).toBe(hearts);
  });

  it('REQ-DELVE-020 a defeat with zero Will is a death, not an exhaustion', () => {
    const { out, reason } = closing('defeat');
    expect(reason).toBe('DEATH');
    expect(out.progress.health.current).toBe(1);
  });
});
