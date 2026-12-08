import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { StartHexActionCommand } from '@hexoflat/engine/commands/hex-engine-commands';
import {
  actOnServerWorld,
  installTravelledWorlds,
  travelOnServer,
} from '@/services/world/served-world';
import { dispatchHexAction, type KnowledgeHost } from './knowledge-controller';
import { inventorySession } from '@/services/inventory/inventory-session';
import type { KnowledgeState } from '@hexoflat/engine/knowledge/state';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';

vi.mock('@/services/inventory/inventory-sync', () => ({
  ensurePresence: vi.fn(() => Promise.resolve(true)),
  sendProgress: vi.fn(),
  sendQuestCommand: vi.fn(),
}));
vi.mock('@/services/world/served-world', () => ({
  actOnServerWorld: vi.fn(),
  installTravelledWorlds: vi.fn(),
  travelOnServer: vi.fn(),
  readCachedWorld: vi.fn(() => null),
}));

const GATE = { columnIndex: 2, rowIndex: 2 };
const TREE = { columnIndex: 3, rowIndex: 2 };
const EMPTY_RESULT = { ok: true, events: [], tileDiffs: [], effects: [] };

function host(
  gate:
    | typeof HEXOBJECT_KEYS.CAVE_ENTRANCE
    | typeof HEXOBJECT_KEYS.CAVE_EXIT = HEXOBJECT_KEYS.CAVE_ENTRANCE,
  locationKey = 'silesia',
): Omit<KnowledgeHost, 'state'> {
  const map = {
    tiles: [
      { coordinates: GATE, hexobject: HexObjectFactory.create(fixtureTokenId(gate, GATE), gate) },
      {
        coordinates: TREE,
        hexobject: HexObjectFactory.create(
          fixtureTokenId(HEXOBJECT_KEYS.TREE, TREE),
          HEXOBJECT_KEYS.TREE,
        ),
      },
    ],
  } as unknown as HexMapModel;
  return {
    heroId: 'hero',
    map,
    context: {
      locationKey,
      mapId: `${locationKey}-map`,
      coordinates: { columnIndex: 2, rowIndex: 3 },
    },
    engineContext: { navigate: vi.fn() },
    hero: { coordinates: { columnIndex: 2, rowIndex: 3 } },
    location: {},
    isCurrent: () => true,
    clientHint: () => ({}),
    applyWorldResult: vi.fn(),
    travelTo: vi.fn(),
  } as unknown as Omit<KnowledgeHost, 'state'>;
}

beforeEach(() => {
  vi.clearAllMocks();
  inventorySession.knowledge = { current: 10 } as KnowledgeState;
});

describe('the destination of a world gate', () => {
  it.each([
    ['enter a cave', HEXOBJECT_KEYS.CAVE_ENTRANCE, 'silesia', 'cave'],
    ['leave a cave', HEXOBJECT_KEYS.CAVE_EXIT, 'cave', 'silesia'],
    ['REQ-DELVE-004 ascend inside a cave', HEXOBJECT_KEYS.CAVE_EXIT, 'cave', 'cave'],
  ] as const)('uses the server destination to %s', async (_name, gate, from, to) => {
    vi.mocked(travelOnServer).mockResolvedValue({
      ...EMPTY_RESULT,
      events: [{ type: 'HEX_ACTION_STARTED', payload: {} }],
    } as never);
    vi.mocked(installTravelledWorlds).mockReturnValue(to);
    const target = host(gate, from);

    await dispatchHexAction(target, command(GATE, EHexActionType.ENTER));

    expect(target.travelTo).toHaveBeenCalledExactlyOnceWith(to);
    expect(target.engineContext.navigate).toHaveBeenCalledExactlyOnceWith(to);
  });
});

function command(coordinates: typeof GATE, actionType: EHexActionType): StartHexActionCommand {
  return {
    type: 'START_HEX_ACTION',
    payload: { heroId: 'hero', coordinates, actionType, toolKey: HEXOBJECT_KEYS.HAND, now: 0 },
  } as unknown as StartHexActionCommand;
}

describe('hex actions while a map transition is in flight', () => {
  it('still sends an ordinary action and ignores only a second transition', async () => {
    let release!: () => void;
    vi.mocked(travelOnServer).mockReturnValue(
      new Promise((done) => {
        release = () => done(EMPTY_RESULT as never);
      }),
    );
    vi.mocked(actOnServerWorld).mockResolvedValue(EMPTY_RESULT as never);
    const target = host();
    const gate = dispatchHexAction(target, command(GATE, EHexActionType.ENTER));
    const again = await dispatchHexAction(target, command(GATE, EHexActionType.ENTER));
    expect(again.events).toEqual([]);
    expect(travelOnServer).toHaveBeenCalledTimes(1);
    await dispatchHexAction(target, command(TREE, EHexActionType.CUT));
    expect(actOnServerWorld).toHaveBeenCalledTimes(1);
    release();
    await gate;
  });
});
