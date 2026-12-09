import type { BattleAction } from '@hexoflat/engine/battle/battle-commands';
import type { BattleState } from '@hexoflat/engine/battle/battle-state';
import { projectBattleEvent, projectBattleForViewer } from '@hexoflat/engine/battle/projection';
import {
  TEST_TOKEN_SECRET,
  testBattleStart,
} from '@hexoflat/engine/battle/battle-entry-test-setup';
import type { BattleReply, BattleRequest } from '@/services/battle/battle-reply';
import { createDevBattleBridge } from '@/a-game-scenes/battle-scene/dev-battle-bridge';
import { useBattleStore } from '@/stores/battle-store';

let cached: ReturnType<typeof create> | null = null;

export function localBattle() {
  const store = useBattleStore();
  if (cached?.store === store) return cached;
  cached = create(store);
  return cached;
}

function startedReply(store: ReturnType<typeof useBattleStore>, set: (next: BattleState) => void) {
  const setup = store.deploy?.setup;
  if (!setup) return null;
  const { battle, events } = testBattleStart({ ...setup, tokenSecret: TEST_TOKEN_SECRET });
  set(battle);
  const projected = events.map((event) => projectBattleEvent(battle, event, 'heroes'));
  const reply: BattleReply = {
    ok: true,
    code: null,
    steps: [{ battle: projectBattleForViewer(battle, 'heroes'), events: projected }],
    events: projected,
    closed: false,
    result: null,
  };
  return Promise.resolve(reply);
}

function create(store: ReturnType<typeof useBattleStore>) {
  let now = 0;
  const bridge = createDevBattleBridge(
    () => null,
    () => store.close(),
    () => now,
  );
  const request = (next: BattleRequest) =>
    (next.kind === 'start' && startedReply(store, (battle) => bridge.replace(battle))) ||
    bridge.request(next);
  store.bindBridge({ ...bridge, request });

  return {
    store,
    bridge,
    state(): BattleState {
      const state = bridge.peek();
      if (!state) throw new Error('No local battle');
      return state;
    },
    set(next: BattleState) {
      bridge.replace(next);
      store.projection = projectBattleForViewer(next, 'heroes');
    },
    act(action: BattleAction, atMs = 0) {
      now = atMs;
      return store.act(action);
    },
    actAll(actions: BattleAction[], atMs = 0) {
      now = atMs;
      return store.actAll(actions);
    },
    runEnemyTurn(atMs = 0) {
      now = atMs;
      return store.runEnemyTurn();
    },
  };
}
