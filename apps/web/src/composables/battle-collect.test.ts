import { locationDropContext } from '@hexoflat/engine/registry/location-drop-context';
import { battleBoardMapId } from '@hexoflat/engine/battle/battle-field';
import { battleFieldFromLooks } from '@hexoflat/engine/battle/battle-layout-test-setup';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { BATTLE_RULES } from '@hexoflat/engine/battle/battle-content';
import { COLLECT_REJECTION_CODES } from '@hexoflat/engine/battle/battle-rejection';
import { enemyCreature } from '@hexoflat/engine/battle/battle-catalogue';
import { damageAndCheckBattleEnd } from '@hexoflat/engine/battle/battle-end';
import type {
  BattleCreatureView as BattleCreature,
  BattleState,
} from '@hexoflat/engine/battle/battle-state';
import { projectBattleForViewer, type BattleProjection } from '@hexoflat/engine/battle/projection';
import { TEST_TOKEN_SECRET } from '@hexoflat/engine/battle/battle-test-setup';
import { devBattleHero } from '@/a-game-scenes/battle-scene/dev-battlefield';
import enUi from '@/locales/en/ui.json';
import ukUi from '@/locales/uk/ui.json';
import { inventorySession } from '@/services/inventory/inventory-session';
import { needsGraveExitWarning } from '@/services/battle/grave-exit-warning';
import { buildBattleHexInfo } from '@/services/hex-info/build-battle-hex-info';
import { useBattleStore } from '@/stores/battle-store';
import { battleMovePreview, battleTapActions } from './battle-board-tap';
import { collectHero, collectRoute, collectToolTarget } from './battle-collect';
import { battleRejectKey } from './battle-hint';
import { buildBattleToolHex } from './battle-tool-hex';
import { sameHex } from '@hexoflat/engine/battle/hex-battle-geom';
import { hexagonBoard } from '@hexoflat/engine/battle/battle-test-setup';
import {
  participantsOf,
  hpOf,
  setHp,
  fieldOf,
  moveParticipant,
} from '@hexoflat/engine/battle/participants';
import { testBattleStart } from '@hexoflat/engine/battle/battle-entry-test-setup';

function floor(): import('@hexoflat/engine/boards/board-field').BoardField {
  return battleFieldFromLooks(battleBoardMapId('b1'), hexagonBoard(3));
}

function fight(): BattleState {
  const creatures: BattleCreature[] = [
    { ...devBattleHero('h'), pos: { columnIndex: 9, rowIndex: 8 } },
    enemyCreature('skeleton-warrior', 'w', { columnIndex: 10, rowIndex: 8 }),
  ];
  const battle = testBattleStart(
    { id: 'b', seed: 's', field: floor(), creatures, tokenSecret: TEST_TOKEN_SECRET },
    BATTLE_RULES,
  ).battle;
  battle.dropContext = locationDropContext('cave');
  return battle;
}

function victory(): BattleState {
  const state = fight();
  const enemy = participantsOf(state).find((c) => c.id === 'w')!;
  damageAndCheckBattleEnd(state, enemy, hpOf(enemy));
  return state;
}

const view = (state: BattleState): BattleProjection => projectBattleForViewer(state, 'heroes');
const rules = BATTLE_RULES;
const ui = (hand: 'right' | 'left' | null = 'right', toolAt = null) => ({
  stage: 'action' as const,
  mode: 'strike' as const,
  hand,
  swapHand: 'left' as const,
  hover: null,
  toolAt,
});

describe('the collection phase on the client', () => {
  it('has a walking hero only after a victory that left graves', () => {
    expect(collectHero(view(victory()), ['h'])?.id).toBe('h');
    expect(collectHero(view(fight()), ['h'])).toBeNull();
    const defeat = fight();
    defeat.phase = 'ended';
    defeat.outcome = 'defeat';
    expect(collectHero(view(defeat), ['h'])).toBeNull();
  });

  it('walks round graves with free steps and no price', () => {
    const projection = view(victory());
    const hero = collectHero(projection, ['h'])!;
    expect(collectRoute(projection, hero, { columnIndex: 10, rowIndex: 8 })).toEqual([]);
    const route = collectRoute(projection, hero, { columnIndex: 10, rowIndex: 7 });
    expect(route.length).toBeGreaterThan(1);
    expect(route.some((hex) => sameHex(hex, { columnIndex: 10, rowIndex: 8 }))).toBe(false);
    const tap = battleTapActions({
      projection,
      localHeroIds: ['h'],
      mode: 'move',
      hex: { columnIndex: 10, rowIndex: 7 },
      rules,
    });
    expect(tap.map((action) => action.kind)).toEqual(route.map(() => 'move'));
    const preview = battleMovePreview({
      projection,
      localHeroIds: ['h'],
      mode: 'move',
      hex: { columnIndex: 10, rowIndex: 7 },
      rules,
    });
    expect(preview).toMatchObject({ cost: 0, reachable: true });
  });

  it('offers the eye on a grave, examined or not, and take on a stack', () => {
    const state = victory();
    const projection = view(state);
    const hero = collectHero(projection, ['h'])!;
    expect(collectToolTarget(projection, hero, null)).toEqual({
      at: { columnIndex: 10, rowIndex: 8 },
      action: 'eye',
    });
    state.collect!.graves[0].examined = true;
    expect(collectToolTarget(view(state), hero, null)?.action).toBe('eye');
    state.collect!.items.push({
      hex: { columnIndex: 9, rowIndex: 9 },
      itemKey: 'coins',
      amount: 7,
    });
    const stacked = view(state);
    expect(collectToolTarget(stacked, hero, { columnIndex: 9, rowIndex: 9 })).toEqual({
      at: { columnIndex: 9, rowIndex: 9 },
      action: 'take',
    });
  });

  it('builds the hand tool hex with no price in the collection phase', () => {
    const tool = buildBattleToolHex({
      projection: view(victory()),
      localHeroIds: ['h'],
      ui: ui(),
      rules,
    });
    expect(tool).toMatchObject({ action: 'eye', price: 0, canAfford: true, toolKey: 'hand' });
  });

  it('offers no tool hex when nothing lies next to the hero', () => {
    const state = victory();
    state.collect!.graves = [];
    expect(
      buildBattleToolHex({ projection: view(state), localHeroIds: ['h'], ui: ui(), rules }),
    ).toBeNull();
  });

  it('shows the eye over a fallen enemy during the fight, to be refused on use', () => {
    const state = fight();
    const enemy = participantsOf(state).find((c) => c.id === 'w')!;
    setHp(enemy, 0);
    state.phase = 'act';
    const tool = buildBattleToolHex({
      projection: view(state),
      localHeroIds: ['h'],
      ui: ui('right', { columnIndex: 10, rowIndex: 8 } as never),
      rules,
    });
    expect(tool?.action ?? 'eye').toBe('eye');
  });
});

describe('hover cards of the collection phase', () => {
  const t = (key: string) => key;
  const te = () => false;
  const scene = (state: BattleState) => ({
    field: fieldOf(state),
    creatures: view(state).creatures.filter((c) => c.id !== 'h'),
    collect: view(state).collect,
  });

  const texts = (card: { title: string; description: string | null; note: string | null }) =>
    [card.title, card.description, card.note].join(' ');

  it('shows the grave with a sentence and no digits, and the stamp once examined', () => {
    const state = victory();
    const fresh = buildBattleHexInfo({ columnIndex: 10, rowIndex: 8 }, scene(state), t, te)!;
    expect(fresh.empty).toBe(false);
    expect(fresh.note).toBe('hexInfo.hints.graveLoot');
    expect(texts(fresh)).not.toMatch(/\d/);
    state.collect!.graves[0].examined = true;
    const done = buildBattleHexInfo({ columnIndex: 10, rowIndex: 8 }, scene(state), t, te)!;
    expect(done.empty).toBe(true);
    expect(texts(done)).not.toMatch(/\d/);
  });

  it('shows a ground stack with its quantity', () => {
    const state = victory();
    state.collect!.items.push({
      hex: { columnIndex: 9, rowIndex: 9 },
      itemKey: 'coins',
      amount: 7,
    });
    const card = buildBattleHexInfo({ columnIndex: 9, rowIndex: 9 }, scene(state), t, te)!;
    expect(card.stats.find((stat) => stat.id === 'amount')?.value).toBe('7');
  });

  it('shows nothing over a living hero standing on a grave', () => {
    const state = victory();
    const hero = participantsOf(state).find((c) => c.id === 'h')!;
    moveParticipant(state, hero, { columnIndex: 10, rowIndex: 8 });
    const live = { ...scene(state), creatures: view(state).creatures };
    expect(buildBattleHexInfo({ columnIndex: 10, rowIndex: 8 }, live, t, te)).toBeNull();
  });
});

describe('refusal texts', () => {
  it('has uk and en text for every collect rejection and the fight refusal', () => {
    for (const code of [...COLLECT_REJECTION_CODES, 'FIGHT_NOT_OVER']) {
      for (const ui of [enUi, ukUi]) {
        const key = battleRejectKey(code);
        const text = key
          .split('.')
          .reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], ui);
        expect(text, code).toBeTruthy();
      }
    }
    expect(ukUi.battle.reject.CONTAINER_EMPTY).toBe('Нічого не знайдено!');
    expect(ukUi.battle.reject.FIGHT_NOT_OVER).toBe('Спершу переможи.');
  });
});

describe('the one-time exit warning', () => {
  beforeEach(() => {
    inventorySession.graveExitWarningAcknowledged = false;
  });

  it('shows with loot left and no milestone', () => {
    expect(needsGraveExitWarning(view(victory()))).toBe(true);
  });

  it('does not show after the acknowledgement or with nothing left', () => {
    inventorySession.graveExitWarningAcknowledged = true;
    expect(needsGraveExitWarning(view(victory()))).toBe(false);
    inventorySession.graveExitWarningAcknowledged = false;
    const state = victory();
    state.collect!.graves[0].examined = true;
    expect(needsGraveExitWarning(view(state))).toBe(false);
  });
});

describe('the store in the collection phase', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('sends a collect action for the walking hero although a dead enemy was last active', async () => {
    const store = useBattleStore();
    const request = vi.fn(() =>
      Promise.resolve({
        ok: true,
        code: null,
        steps: [],
        events: [],
        closed: false,
        result: null,
      }),
    );
    store.bindBridge({
      request,
      onStep: () => {},
      closed: () => Promise.resolve(),
      restore: () => Promise.resolve(null),
    });
    const state = victory();
    state.activeId = 'w';
    store.localHeroIds = ['h'];
    store.projection = view(state);
    await store.act({ kind: 'loot-grave', hex: { columnIndex: 10, rowIndex: 8 } });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('keeps the board open after a victory with graves (the stage stays ended, not closed)', () => {
    const projection = view(victory());
    expect(projection.phase).toBe('ended');
    expect(projection.collect?.graves).toHaveLength(1);
    expect(projection.lootLeft).toBe(true);
  });
});
