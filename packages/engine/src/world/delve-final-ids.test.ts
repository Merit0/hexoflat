import { describe, expect, it } from 'vitest';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { coveredTokenId, drawnTokenId, playTokenId } from '../boards/token-ids';
import { DELVE_PROFILES } from '../content/delves';
import {
  currentLevelOf,
  emptyDelves,
  enterDelveLevel,
  openDelve,
  type DelveRecord,
} from '../delves/delve-record';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { placedSquads } from '../squads/squad-state';
import { ensureDelveEntryPuzzle } from './delve-entry-puzzle';
import { delveLevelSource } from './delve-world';
import { GameBoards } from './game-boards';
import { buildServerWorld, type ServerWorld } from './server-world';
import { testGame } from './game-boards-test-setup';
import { tokenIdOn } from './token-commands';

const HERO = 'hero-final-ids';
const SECRETS = ['final-0', 'final-1', 'final-2'];

interface BuiltLevel {
  world: ServerWorld;
  game: GameBoards;
  assembled: Map<string, THexobject>;
}

function records(profileIndex: number, secret: string): DelveRecord[] {
  const opened = openDelve(emptyDelves(), {
    heroId: HERO,
    entranceId: 'silesia.10-3',
    secret,
    profile: DELVE_PROFILES[profileIndex],
  });
  let { delves, record } = opened;
  return opened.record.levels.map(({ index }) => {
    if (index > 0) ({ delves, record } = enterDelveLevel(delves, record, { heroId: HERO, index }));
    return record;
  });
}

function buildLevel(record: DelveRecord): BuiltLevel {
  const source = delveLevelSource(record);
  if (source.kind !== 'RECIPE') throw new Error('a delve level is built from its recipe');
  const { locationKey, mapId, worldSeed, recipe, params, pipelineVersion } = source;
  const game = testGame();
  const created = runBoardPipeline(recipe, {
    boardId: mapId,
    seed: worldSeed,
    params,
    pipelineVersion,
    game,
  });
  const assembled = new Map(
    created.map.tiles.flatMap((tile) =>
      [tokenIdOn(created.map, tile), tokenIdOn(created.map, tile, 'COVERED')].flatMap((id) =>
        id === null ? [] : [[id, game.tokenById(id)!] as const],
      ),
    ),
  );
  const world = buildServerWorld(
    { locationKey, mapId, worldSeed, recipe, heroId: HERO, sight: NO_GEAR },
    created,
  );
  ensureDelveEntryPuzzle(world, record);
  return { world, game, assembled };
}

const LEVELS = DELVE_PROFILES.flatMap((_, profileIndex) =>
  SECRETS.flatMap((secret) => records(profileIndex, secret)),
).map((record) => ({ name: currentLevelOf(record).mapId, record }));

describe('REQ-ID-03 a delve level is assembled with its final token ids', () => {
  it.skip.each(LEVELS)('REQ-ID-03 $name holds only <mapId> ids', ({ record }) => {
    const { world } = buildLevel(record);
    const serials = new Set(
      Array.from({ length: world.map.tokenIds!.next - 1 }, (_, n) =>
        playTokenId(world.mapId, n + 1),
      ),
    );
    expect(world.map.tokenIds?.boardId).toBe(world.mapId);
    for (const tile of world.map.tiles) {
      const top = tokenIdOn(world.map, tile);
      if (top !== null && !serials.has(top))
        expect(top).toBe(drawnTokenId(world.mapId, tile.coordinates));
      if (tokenIdOn(world.map, tile, 'COVERED') !== null)
        expect(tokenIdOn(world.map, tile, 'COVERED')).toBe(
          coveredTokenId(world.mapId, tile.coordinates),
        );
    }
  });

  it.skip.each(LEVELS)('REQ-ID-03 $name generation emits no TOKEN_REMOVED', ({ record }) => {
    const { game } = buildLevel(record);
    const events = game.tokenEvents.peek();
    expect(events.filter(({ type }) => type === 'TOKEN_REMOVED')).toEqual([]);
    const placed = events.flatMap((event) =>
      event.type === 'TOKEN_PLACED' ? [event.payload.tokenId] : [],
    );
    expect(new Set(placed).size).toBe(placed.length);
  });

  it.skip.each(LEVELS)('REQ-ID-03 $name keeps the assembled token instances', ({ record }) => {
    const { world, game, assembled } = buildLevel(record);
    const changed = new Set(
      game.tokenEvents
        .peek()
        .flatMap((event) => (event.type === 'TOKEN_STATE_CHANGED' ? [event.payload.tokenId] : [])),
    );
    for (const [id, token] of assembled) {
      if (changed.has(id)) continue;
      expect(game.tokenById(id)).toBe(token);
    }
    for (const { squad } of placedSquads(world.map))
      if (squad.creature.guards) expect(game.tokenById(squad.creature.guards)).not.toBeNull();
  });
});
