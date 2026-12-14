import type { StrikeResolution } from '@hexoflat/engine/battle/strike-pipeline';
import { aimOptions } from '@hexoflat/engine/battle/reaction';
import { BATTLE_RULES } from '@hexoflat/engine/battle/battle-content';
import { battleDistance, hexNeighbours, sameHex } from '@hexoflat/engine/battle/hex-battle-geom';
import { isFreeHex } from '@hexoflat/engine/battle/battle-board';
import {
  battleFieldLooks,
  battleHexLook,
  capableTokens,
} from '@hexoflat/engine/battle/battle-field';
import { controlledHero } from '@/composables/battle-board-tap';
import type { BattleProjection } from '@hexoflat/engine/battle/projection';
import { apiClient } from '@/api/client';
import { inventorySession } from '@/services/inventory/inventory-session';
import { observeServerClock } from '@/services/battle/battle-clock';
import { useBattleStore } from '@/stores/battle-store';
import { itemLook } from '@/render/token-look';
import type { THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { parseCoordinateKey } from '@hexoflat/engine/boards/board-cell-map';

interface FixtureAnswer {
  battleView: BattleProjection | null;
  serverNowMs: number;
  taskCorrectOption: number | null;
}

let taskCorrectOption: number | null = null;

async function serverFixture(body: Record<string, unknown>): Promise<void> {
  const sentAt = Date.now();
  let answer: FixtureAnswer;
  try {
    answer = await apiClient.post<FixtureAnswer>('/player/dev/battle-fixture', body, {
      headers: { 'X-Player-Session': inventorySession.sessionToken ?? '' },
    });
  } catch (error) {
    throw new Error(
      `Battle fixture refused (start the API with HEXOFLAT_E2E_FIXTURES=1): ${String(error)}`,
    );
  }
  observeServerClock(answer.serverNowMs, sentAt, Date.now());
  useBattleStore().projection = answer.battleView;
  taskCorrectOption = answer.taskCorrectOption;
}

export function finishOpenBattle(outcome: 'victory' | 'defeat'): Promise<void> {
  return serverFixture({ kind: 'finish', outcome });
}

export function giveHeroTheTurn(willPerTurn: number): Promise<void> {
  return serverFixture({ kind: 'hero-turn', will: willPerTurn });
}

export function crowdTheHero(adjacent = 2, far = 0): Promise<void> {
  return serverFixture({ kind: 'crowd', adjacent, far });
}

export function holdTheWindowOpen(extraMs: number): Promise<void> {
  return serverFixture({ kind: 'hold-window', extraMs });
}

export function giveEnemyTheTurn(willPerTurn: number): Promise<void> {
  return serverFixture({ kind: 'enemy-turn', will: willPerTurn });
}

export interface BattleHexPoint {
  x: number;
  y: number;
}

let hexPointProbe: ((hex: IHexCoordinates) => BattleHexPoint | null) | null = null;

export function registerBattleHexProbe(
  probe: ((hex: IHexCoordinates) => BattleHexPoint | null) | null,
): void {
  hexPointProbe = probe;
}

export interface BattleSnapshot {
  round: number;
  phase: string;
  activeId: string;
  order: string[];
  draws: Record<string, number>;
  turnWill: number;
  reaction: { stage: 'block' | 'aim'; attackerId: string; defenderId: string } | null;
  creatures: {
    id: string;
    side: string;
    hp: number;
    maxHp: number;
    columnIndex: number;
    rowIndex: number;
  }[];
  wounds: Record<string, IHexCoordinates[]>;
  heroDistances: Record<string, number>;
  placedShields: number;
  revealedShields: number;
  heroFreeNeighbours: IHexCoordinates[];
  terrain: Record<string, number>;
  terrainByHex: Record<string, string>;
  aimOptions: IHexCoordinates[];
}

function heroDistanceTo(
  battle: { creatures: { side: string; pos: IHexCoordinates }[] },
  pos: IHexCoordinates,
): number {
  const hero = battle.creatures.find((c) => c.side === 'heroes');
  return hero ? battleDistance(hero.pos, pos) : -1;
}

function freeBesideHero(battle: BattleProjection): IHexCoordinates[] {
  const hero = battle.creatures.find((c) => c.side === 'heroes');
  if (!hero) return [];
  return Object.keys(battle.field.cells)
    .map(parseCoordinateKey)
    .filter(
      (hex) =>
        battleHexLook(battle.field, hex) === 'floor' &&
        battleDistance(hex, hero.pos) === 1 &&
        isFreeHex(battle, hex),
    );
}

function terrainCounts(battle: BattleProjection): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const look of Object.values(battleFieldLooks(battle.field)))
    counts[look] = (counts[look] ?? 0) + 1;
  counts.boulder = capableTokens(battle.field, 'pushable').length;
  return counts;
}

export function readBattleSnapshot(): BattleSnapshot | null {
  const store = useBattleStore();
  const view = store.projection;
  if (!view) return null;
  const battle = view;
  const hero = controlledHero(view, store.localHeroIds);
  const strike = hero ? view.pending.find((s) => s.attackerId === hero.id) : undefined;
  const options =
    hero && strike && view.reaction?.stage === 'aim'
      ? aimOptions(view, hero, strike, view.turnWill, BATTLE_RULES, view.reaction.ranged)
      : [];
  return {
    round: battle.round,
    phase: battle.phase,
    activeId: battle.activeId,
    order: [...battle.order],
    draws: { ...battle.draws },
    turnWill: battle.turnWill,
    reaction: view.reaction
      ? {
          stage: view.reaction.stage,
          attackerId: view.reaction.attackerId,
          defenderId: view.reaction.defenderId,
        }
      : null,
    creatures: battle.creatures.map((c) => ({
      id: c.id,
      side: c.side,
      hp: c.hp,
      maxHp: c.maxHp,
      columnIndex: c.pos.columnIndex,
      rowIndex: c.pos.rowIndex,
    })),
    wounds: {},
    heroDistances: Object.fromEntries(
      battle.creatures
        .filter((c) => c.side === 'enemies')
        .map((c) => [c.id, heroDistanceTo(battle, c.pos)]),
    ),
    placedShields: battle.placedShields.length,
    revealedShields: store.revealedShields.length,
    heroFreeNeighbours: freeBesideHero(battle),
    terrain: terrainCounts(battle),
    terrainByHex: battleFieldLooks(battle.field),
    aimOptions: options.map((h) => ({ columnIndex: h.columnIndex, rowIndex: h.rowIndex })),
  };
}

export interface BattleHandsSnapshot {
  right: string | null;
  left: string | null;
  bag: string[];
  will: number;
}

export function readBattleHands(): BattleHandsSnapshot | null {
  const battle = useBattleStore().projection;
  const hero = battle?.creatures.find((creature) => creature.side === 'heroes');
  if (!battle || !hero) return null;
  return {
    right: hero.hands.right?.key ?? null,
    left: hero.hands.left?.key ?? null,
    bag: hero.bag.map((item) => item.key),
    will: battle.turnWill,
  };
}

export interface BattleCollectSnapshot {
  collecting: boolean;
  outcome: string | null;
  lootLeft: boolean;
  heroHex: IHexCoordinates | null;
  heroFreeHexes: IHexCoordinates[];
  graves: {
    columnIndex: number;
    rowIndex: number;
    examined: boolean;
    standHexes: IHexCoordinates[];
  }[];
  items: {
    columnIndex: number;
    rowIndex: number;
    itemKey: string;
    amount: number;
    standHexes: IHexCoordinates[];
    besideHero: boolean;
  }[];
}

export function readBattleCollect(): BattleCollectSnapshot | null {
  const view = useBattleStore().projection;
  if (!view) return null;
  const hero = view.creatures.find((creature) => creature.side === 'heroes');
  return {
    collecting: !!view.collect && view.phase === 'ended' && view.outcome === 'victory',
    outcome: view.outcome ?? null,
    lootLeft: !!view.lootLeft,
    heroHex: hero ? { columnIndex: hero.pos.columnIndex, rowIndex: hero.pos.rowIndex } : null,
    heroFreeHexes: hero
      ? hexNeighbours(hero.pos)
          .filter((hex) => isFreeHex(view, hex))
          .map((hex) => ({ columnIndex: hex.columnIndex, rowIndex: hex.rowIndex }))
      : [],
    graves: (view.collect?.graves ?? []).map((grave) => ({
      columnIndex: grave.hex.columnIndex,
      rowIndex: grave.hex.rowIndex,
      examined: grave.examined,
      standHexes: hexNeighbours(grave.hex)
        .filter((hex) => isFreeHex(view, hex))
        .map((hex) => ({ columnIndex: hex.columnIndex, rowIndex: hex.rowIndex })),
    })),
    items: (view.collect?.items ?? []).map((item) => ({
      columnIndex: item.hex.columnIndex,
      rowIndex: item.hex.rowIndex,
      itemKey: item.itemKey,
      amount: item.amount,
      standHexes: hexNeighbours(item.hex)
        .filter((hex) => isFreeHex(view, hex))
        .map((hex) => ({ columnIndex: hex.columnIndex, rowIndex: hex.rowIndex })),
      besideHero: !!hero && hexNeighbours(hero.pos).some((hex) => sameHex(hex, item.hex)),
    })),
  };
}

export function battleTestHooks() {
  return {
    isBattleEngaged(): boolean {
      return useBattleStore().engagement !== null;
    },
    async prepareShieldStrike(openDirections?: boolean): Promise<void> {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') throw new Error('E2E hooks are off');
      await serverFixture({ kind: 'shield-strike', ...(openDirections ? { openDirections } : {}) });
    },
    async prepareCritTarget(): Promise<void> {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') throw new Error('E2E hooks are off');
      await serverFixture({ kind: 'crit-target' });
    },
    getLastBattleStrike() {
      const event = useBattleStore().lastHeroEvents.find((entry) => entry.type === 'STRIKE_LANDED');
      return event?.type === 'STRIKE_LANDED' ? (event.payload as StrikeResolution) : null;
    },
    async prepareTrophyTarget(): Promise<void> {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') throw new Error('E2E hooks are off');
      await serverFixture({ kind: 'trophy-target' });
    },
    getBattleTrophy() {
      const view = useBattleStore().projection;
      return view
        ? {
            corpses: view.creatures
              .filter((creature) => creature.side === 'enemies' && creature.hp === 0)
              .map((creature) => ({ id: creature.id, bonus: creature.trophyBonus ?? 0 })),
            items: view.collect?.items ?? [],
          }
        : null;
    },
    async forceUniqueDrops(): Promise<void> {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') throw new Error('E2E hooks are off');
      await serverFixture({ kind: 'force-unique-drops' });
    },
    getBattleUniqueItems() {
      const items = useBattleStore().projection?.collect?.items ?? [];
      return items.flatMap(({ hex, itemKey, token }) =>
        token?.tier === 'unique'
          ? [
              {
                columnIndex: hex.columnIndex,
                rowIndex: hex.rowIndex,
                tokenId: token.id,
                uniqueKey: token.uniqueKey ?? null,
                tokenType: token.tokenType,
                tier: token.tier,
                light: itemLook({ key: itemKey as THexobjectKey, token }).light,
              },
            ]
          : [],
      );
    },
    async openBattleTask(): Promise<number> {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') throw new Error('E2E hooks are off');
      await serverFixture({ kind: 'saw-task' });
      if (taskCorrectOption === null || taskCorrectOption < 0) throw new Error('No task answer');
      return taskCorrectOption;
    },
    getBattleHands(): BattleHandsSnapshot | null {
      return readBattleHands();
    },
    getBattleCollect(): BattleCollectSnapshot | null {
      return readBattleCollect();
    },
    getBattleSnapshot(): BattleSnapshot | null {
      return readBattleSnapshot();
    },
    async holdTheWindowOpen(extraMs: number): Promise<void> {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
      await holdTheWindowOpen(extraMs);
    },
    async crowdTheHero(adjacent?: number, far?: number): Promise<void> {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
      await crowdTheHero(adjacent, far);
    },
    async giveEnemyTheTurn(): Promise<void> {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
      await giveEnemyTheTurn(20);
    },
    getBattleHexPoint(columnIndex: number, rowIndex: number): BattleHexPoint | null {
      return hexPointProbe ? hexPointProbe({ columnIndex, rowIndex }) : null;
    },
    async giveHeroTheTurn(will = 20): Promise<void> {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
      await giveHeroTheTurn(will);
    },
    async finishBattle(outcome: 'victory' | 'defeat'): Promise<void> {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
      await finishOpenBattle(outcome);
    },
  };
}
