import { battleDocumentOf, restoreBattleDocument } from '../battle/battle-document';
import { GameBoards } from './game-boards';
import { expect } from 'vitest';
import { creatureById } from '../battle/battle-board';
import type { BattleState } from '../battle/battle-state';
import { battleWorld, type BattleWorldOutcome } from './battle-world';
import type { TravelRun } from './travel-types';
import { emptyInventoryState, mintItem, type InventoryState } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { HERO } from '../squads/squad-test-setup';

export function inventory(): InventoryState {
  const inv = emptyInventoryState(HERO);
  inv.equip.weapon = mintItem(inv, HEXOBJECT_KEYS.SWORD, 1);
  inv.equip.shield = mintItem(inv, HEXOBJECT_KEYS.SHIELD, 1);
  inv.bag[0] = mintItem(inv, HEXOBJECT_KEYS.HEALTH_BOTTLE, 1);
  return inv;
}

type Payload = Parameters<typeof battleWorld>[1];

export function ok(outcome: BattleWorldOutcome) {
  if (!outcome.ok) throw new Error(`refused: ${outcome.code}`);
  return outcome;
}

export class Table {
  run: TravelRun;
  constructor(run: TravelRun) {
    this.run = run;
  }
  send(payload: Payload, at: number = this.run.now): BattleWorldOutcome {
    const outcome = battleWorld({ ...this.run, now: at }, payload);
    if (outcome.ok) {
      this.run = {
        ...this.run,
        world: outcome.world,
        progress: outcome.progress,
        inventory: outcome.inventory,
        now: at,
      };
    }
    return outcome;
  }
  hero(action: Extract<Payload, { kind: 'hero' }>['action'], at?: number) {
    return this.send({ kind: 'hero', heroId: HERO, action }, at);
  }
  get battle(): BattleState {
    return this.run.world.battle!;
  }
  get active() {
    return creatureById(this.battle, this.battle.activeId)!;
  }
  playUntil(side: 'heroes' | 'enemies', limit = 60): void {
    for (let i = 0; i < limit; i += 1) {
      const idle = !this.battle.reaction && this.battle.phase === 'act';
      if (this.battle.phase === 'ended' || (idle && this.active.side === side)) break;
      const at = this.run.now + 1000;
      if (this.battle.reaction && this.active.side === 'heroes')
        this.hero({ kind: 'take-hit' }, at);
      else if (this.active.side === 'heroes') this.hero({ kind: 'end-turn' }, at);
      else this.send({ kind: 'run-enemy-turn', heroId: HERO }, at);
    }
    expect(this.active.side).toBe(side);
  }
}

export function restoreTestWorldBattle(previous: TravelRun['world'], world: TravelRun['world']) {
  if (!previous.battle || !world.battle) return world;
  const game = GameBoards.ofBoard(world.map);
  game.load(world);
  restoreBattleDocument(world.battle, battleDocumentOf(previous.battle, world.mapId), {
    game,
    locationKey: world.locationKey,
  });
  return world;
}
