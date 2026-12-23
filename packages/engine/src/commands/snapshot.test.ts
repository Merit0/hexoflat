import { exploreCells, exploredKeysOf } from '../world/exploration-test-setup';
import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { CONTENT_VERSION } from '../content/content-version';
import { sha256Hex } from '../utils/hash/sha256';
import type { HeroState } from '../hero-movement/hero-state';
import type { HexEngineState } from './apply-command';
import {
  deserializeState,
  serializeState,
  SnapshotChecksumError,
  StaleSnapshotError,
} from './snapshot';
import { fixtureTokenId } from '../world/token-ids-test-setup';
import { testBoard, putTestToken, testGame } from '../world/game-boards-test-setup';

function buildState(): HexEngineState {
  const map = testBoard({ id: 'snapshot-test', width: 2, height: 2 });
  const tile = map.cells[0];
  exploreCells(map, tile.coordinates);
  putTestToken(
    map,
    tile,
    HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.TREE, tile.coordinates),
      HEXOBJECT_KEYS.TREE,
    ),
  );

  const hero: HeroState = {
    id: 'hero-1',
    controlledBy: 'user-1',
    coordinates: { columnIndex: 0, rowIndex: 0 },
    heroSteps: 3,
  };

  return { map, heroes: { [hero.id]: hero } };
}

describe('snapshot: serializeState / deserializeState', () => {
  it('round-trips map and heroes', () => {
    const state = buildState();

    const payload = serializeState(state);
    const restored = deserializeState(payload, testGame());

    expect(restored.map.toJSON()).toEqual(state.map.toJSON());
    expect(restored.heroes).toEqual(state.heroes);
  });

  it('round-trips the explored cells', () => {
    const state = buildState();

    const restored = deserializeState(serializeState(state), testGame());

    expect(exploredKeysOf(restored.map)).toEqual(exploredKeysOf(state.map));
  });

  it('stamps the current content version on the payload', () => {
    const payload = serializeState(buildState());

    expect(payload.version).toBe(CONTENT_VERSION);
  });

  it('stamps a checksum that changes if the content differs', () => {
    const payloadA = serializeState(buildState());

    const otherState = buildState();
    otherState.heroes['hero-1'].heroSteps = 99;
    const payloadB = serializeState(otherState);

    expect(payloadA.checksum).toHaveLength(64);
    expect(payloadA.checksum).not.toBe(payloadB.checksum);
  });

  it('REQ-SAVE-24 refuses old snapshot versions even with a valid checksum', () => {
    const state = buildState();
    const stored = (version: number) => {
      const { board, map, explored, heroes, rngState } = serializeState(state);
      const old = { version, board, map, explored, heroes };
      return { ...old, checksum: sha256Hex(JSON.stringify(old)), rngState };
    };

    expect(() => deserializeState(stored(2), testGame())).toThrow(StaleSnapshotError);
    expect(() => deserializeState({ ...stored(2), version: 3 }, testGame())).toThrow(
      SnapshotChecksumError,
    );
    expect(() => deserializeState(stored(1), testGame())).toThrow(StaleSnapshotError);
  });

  it('throws StaleSnapshotError when the payload version does not match CONTENT_VERSION', () => {
    const payload = serializeState(buildState());
    const stale = { ...payload, version: 1 };

    expect(() => deserializeState(stale, testGame())).toThrow(StaleSnapshotError);
  });

  it('throws SnapshotChecksumError when the checksum does not match the content', () => {
    const payload = serializeState(buildState());
    const tampered = { ...payload, checksum: 'not-a-real-checksum' };

    expect(() => deserializeState(tampered, testGame())).toThrow(SnapshotChecksumError);
  });

  it('round-trips rngState', () => {
    const state: HexEngineState = { ...buildState(), rngState: { seed: 'abc', counter: 7 } };

    const restored = deserializeState(serializeState(state), testGame());

    expect(restored.rngState).toEqual({ seed: 'abc', counter: 7 });
  });

  it('stamps a fresh rngState when the state has none', () => {
    const payload = serializeState(buildState());

    expect(payload.rngState?.counter).toBe(0);
    expect(typeof payload.rngState?.seed).toBe('string');
    expect(payload.rngState?.seed.length).toBeGreaterThan(0);
  });

  it('deserializes a pre-rngState payload with a fresh seed instead of discarding it', () => {
    const payload = serializeState(buildState());
    delete (payload as { rngState?: unknown }).rngState;

    const restored = deserializeState(payload, testGame());

    expect(restored.rngState?.counter).toBe(0);
    expect(typeof restored.rngState?.seed).toBe('string');
    expect(restored.map.toJSON()).toEqual(buildState().map.toJSON());
  });

  it('keeps the checksum independent of rngState', () => {
    const state = buildState();

    const a = serializeState({ ...state, rngState: { seed: 'x', counter: 1 } });
    const b = serializeState({ ...state, rngState: { seed: 'y', counter: 99 } });

    expect(a.checksum).toBe(b.checksum);
  });
});

describe('snapshot: inventory', () => {
  it('round-trips the inventory state and keeps old payloads without it loadable', async () => {
    const { emptyInventoryState } = await import('../inventory/inventory-state');
    const state = { ...buildState(), inventory: emptyInventoryState('hero-1') };
    const back = deserializeState(serializeState(state), testGame());
    expect(back.inventory).toEqual(state.inventory);

    const old = serializeState(buildState());
    expect(old).not.toHaveProperty('inventory');
    expect(deserializeState(old, testGame()).inventory).toBeUndefined();
  });

  it('detects a tampered inventory through the checksum', async () => {
    const { emptyInventoryState } = await import('../inventory/inventory-state');
    const payload = serializeState({ ...buildState(), inventory: emptyInventoryState('hero-1') });
    const tampered = { ...payload, inventory: { ...payload.inventory!, revision: 9 } };
    expect(() => deserializeState(tampered, testGame())).toThrow(SnapshotChecksumError);
  });
});
