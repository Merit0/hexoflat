import { describe, expect, it } from 'vitest';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import { DELVE_PROFILES } from '../content/delves';
import {
  currentLevelOf,
  emptyDelves,
  enterDelveLevel,
  openDelve,
  type DelvesState,
} from '../delves/delve-record';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import type { ISerializedHexTile } from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { engagedSquads, placedSquads } from '../squads/squad-state';
import { coordinateKey } from '../utils/hex-utils';
import { createDelveWorld } from './delve-world';
import { deserializeWorld, serializeWorld, type ServerWorld } from './server-world';
import { drawnTokenId } from '../boards/token-ids';
import { testGame } from './game-boards-test-setup';
import { tokenOn } from './token-commands';

const HERO = 'hero-gen-id';
const ENTRANCE = 'silesia.10-3';

function visitLevels(secret: string, delves: DelvesState = emptyDelves()): ServerWorld[] {
  const opened = openDelve(delves, {
    heroId: HERO,
    entranceId: ENTRANCE,
    secret,
    profile: DELVE_PROFILES[0],
  });
  let { delves: state, record } = opened;
  return opened.record.levels.map(({ index }) => {
    if (index > 0)
      ({ delves: state, record } = enterDelveLevel(state, record, { heroId: HERO, index }));
    expect(currentLevelOf(record).index).toBe(index);
    return createDelveWorld(record, HERO, NO_GEAR, testGame());
  });
}

function cellId(
  world: ServerWorld,
  tile: { coordinates: { columnIndex: number; rowIndex: number } },
) {
  return `${world.mapId}:${coordinateKey(tile.coordinates)}`;
}

function guardedLevel(): ServerWorld {
  for (let index = 0; index < 200; index += 1) {
    const level = visitLevels(`guarded-${index}`).find((world) =>
      placedSquads(world.map).some(({ squad }) => squad.creature.guards),
    );
    if (level) return level;
  }
  throw new Error('no guarded chest in 200 visits');
}

function legacyId(tile: ISerializedHexTile, object: THexobject): string {
  return `${coordinateKey(tile.coordinates!)}:${object.hexobjectKey}`;
}

function asLegacySave(world: ServerWorld): unknown {
  const saved = structuredClone(serializeWorld(world));
  delete saved.nextTokenSerial;
  const old = new Map<string, string>();
  for (const tile of saved.map.tiles) {
    if (tile.hiddenObject) {
      const hiddenId = legacyId(tile, tile.hiddenObject);
      old.set(`hidden:${tile.hiddenObject.id}`, hiddenId);
      tile.hiddenObject.id = hiddenId;
    }
    if (tile.hexobject) {
      const id = legacyId(tile, tile.hexobject);
      if (!tile.hiddenObject) old.set(tile.hexobject.id, id);
      tile.hexobject.id = id;
    }
  }
  for (const tile of saved.map.tiles)
    for (const object of [tile.hexobject, tile.hiddenObject])
      if (object && 'creature' in object && object.creature.guards)
        object.creature.guards = old.get(object.creature.guards)!;
  for (const placement of saved.map.config) {
    const overrides = placement.hexobject?.overrides;
    if (typeof overrides?.guards === 'string') overrides.guards = old.get(overrides.guards)!;
  }
  const engagement = saved.engagement;
  if (engagement) {
    engagement.squadId = old.get(engagement.squadId)!;
    engagement.squadIds = engagement.squadIds?.map((id) => old.get(id)!);
  }
  return saved;
}

function engageGuards(world: ServerWorld): void {
  const guards = placedSquads(world.map).filter(({ squad }) => squad.creature.guards);
  world.engagement = {
    squadId: guards[0].squad.id,
    squadIds: guards.map(({ squad }) => squad.id),
    ambush: false,
    heroAt: { ...world.heroCoordinates! },
    heroIds: [HERO],
    startItems: {},
  };
}

describe('REQ-GEN-ID-01: delve token ids are unique on every level of a visit and across visits', () => {
  it('each placed token has its board cell id and no id repeats over two visits', () => {
    const first = visitLevels('visit-secret');
    const second = visitLevels('visit-secret', { opened: { [ENTRANCE]: 1 }, records: {} });
    const levels = [...first, ...second];
    expect(new Set(levels.map(({ mapId }) => mapId)).size).toBe(levels.length);
    const ids: string[] = [];
    for (const world of levels) {
      for (const tile of world.map.tiles) {
        const top = tokenOn(world.map, tile);
        if (top) {
          expect(top.id).toBe(cellId(world, tile));
          ids.push(top.id);
        }
        const covered = tokenOn(world.map, tile, 'COVERED');
        if (covered) {
          expect(covered.id).toBe(`${cellId(world, tile)}:covered`);
          ids.push(covered.id);
        }
      }
      expect(world.map.tokenIds).toEqual({ boardId: world.mapId, next: 1 });
    }
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('a guarding squad names the board id of its chest and the chest keeps its delve key', () => {
    const world = guardedLevel();
    const guards = placedSquads(world.map).filter(({ squad }) => squad.creature.guards);
    const chest = world.map.tiles.find(
      (tile) => tokenOn(world.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CHEST,
    )!;
    for (const { squad } of guards) expect(squad.creature.guards).toBe(cellId(world, chest));
    expect(tokenOn(world.map, chest)!.container?.delveKey).toBe(true);
  });

  it('a token made in play gets the next play serial of its board', () => {
    const [world] = visitLevels('mint-secret');
    expect(world.map.mintTokenId()).toBe(`${world.mapId}:t1`);
    expect(world.map.mintTokenId()).toBe(`${world.mapId}:t2`);
    const restored = deserializeWorld(
      JSON.parse(JSON.stringify(serializeWorld(world))),
      0,
      testGame(),
    );
    expect(restored.map.mintTokenId()).toBe(`${world.mapId}:t3`);
  });
});

describe('REQ-GEN-ID-04: an old open delve save reads with every id rewritten', () => {
  it('a level with a guarded chest and an open engagement loads as the same world with board ids', () => {
    const world = guardedLevel();
    engageGuards(world);
    const legacy = asLegacySave(world);
    const text = JSON.stringify(legacy);
    expect(text).not.toContain(`${world.mapId}:`);
    const restored = deserializeWorld(JSON.parse(text), 0, testGame());
    expect(serializeWorld(restored)).toEqual(serializeWorld(world));
    expect(engagedSquads(restored.map, restored.engagement!)).not.toBeNull();
    expect(restored.map.mintTokenId()).toBe(`${world.mapId}:t1`);
  });

  it('every level of an old visit loads with ids on its own board', () => {
    for (const world of visitLevels('legacy-visit')) {
      const restored = deserializeWorld(asLegacySave(world), 0, testGame());
      expect(serializeWorld(restored)).toEqual(serializeWorld(world));
    }
  });
});
