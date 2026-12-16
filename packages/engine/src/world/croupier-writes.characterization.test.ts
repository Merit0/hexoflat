import { describe, expect, it } from 'vitest';
import { normalizeTokenIds } from '../boards/token-ids-test-setup';
import { buildHero } from '../commands/command-test-context';
import { applyEffectsCommand } from '../effects/apply-effects';
import type { Effect } from '../effects/registry';

import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { freeBeside, game, HERO, inside, place } from './delve-world-test-setup';
import type { ServerWorld } from './server-world';
import { testGame } from './game-boards-test-setup';
import { boardFromJson } from './game-boards';
import { servedHidden, servedTop } from './served-tile-test-setup';

type Board = 'static' | 'delve';

const BOARDS: Board[] = ['static', 'delve'];

function worldOn(board: Board): ServerWorld {
  return board === 'delve' ? inside().run.world : game().run.world;
}

function cellOf(world: ServerWorld, at: IHexCoordinates) {
  const json = world.map.toJSON();
  const tile = json.tiles.find(
    ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(at),
  );
  return {
    at: coordinateKey(at),
    hexobject: servedTop(tile) ?? null,
    hiddenObject: servedHidden(tile) ?? null,
    isRevealed: tile?.isRevealed ?? null,
    pendingAction: tile?.pendingAction ?? null,
  };
}

function tokenCount(world: ServerWorld): number {
  return world.map.toJSON().tiles.filter((tile) => servedTop(tile)).length;
}

function effectOn(world: ServerWorld, effect: Effect) {
  const state = {
    map: world.map,
    heroes: { [HERO]: buildHero({ id: HERO, coordinates: { ...world.heroCoordinates! } }) },
    battle: undefined,
    engagement: undefined,
  };
  const before = tokenCount(world);
  const { events } = applyEffectsCommand(state, {
    type: 'APPLY_EFFECTS',
    payload: { effects: [effect] },
  });
  return {
    events,
    engagement: state.engagement ?? null,
    tokens: { before, after: tokenCount(world) },
    cell: cellOf(world, effect.target),
  };
}

describe('REQ-ACT-05 characterization: a due regrowth timer puts its token back at load', () => {
  it.skip('on the static board: the regrown token stands on its cell after load', () => {
    const world = worldOn('static');
    const json = structuredClone(world.map.toJSON());
    const tile = json.tiles.find((tile) => tile.resourceSpawner?.enabled && servedTop(tile))!;
    expect(tile).toBeDefined();
    Object.assign(tile, { hexobject: null });
    tile.resourceSpawner = { ...tile.resourceSpawner!, nextSpawnAt: 5 };
    const loaded = boardFromJson(json, 10, {
      keepUseActions: true,
      tokens: testGame().tokens,
      tokenIds: world.map.tokenIds!,
    });
    const regrown = loaded
      .toJSON()
      .tiles.find(
        ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(tile.coordinates),
      )!;
    expect(servedTop(regrown)).not.toBeNull();
    expect(
      normalizeTokenIds({
        at: coordinateKey(tile.coordinates),
        hexobject: servedTop(regrown),
        resourceSpawner: regrown.resourceSpawner,
      }),
    ).toMatchSnapshot();
  });
});

describe('REQ-ACT-06 characterization: the remove-object effect takes the token off', () => {
  it.skip.each(BOARDS)('on a %s board: the token and any cover leave the marked hex', (board) => {
    const world = worldOn(board);
    const target = place(world, HEXOBJECT_KEYS.SKELETON_PACK);
    const out = effectOn(world, { effectId: 'remove-object', target });
    expect(out.tokens.after).toBe(out.tokens.before - 1);
    expect(normalizeTokenIds(out)).toMatchSnapshot();
  });
});

describe('REQ-ACT-07 characterization: the start-battle effect places its named squad', () => {
  it.skip.each(BOARDS)(
    'on a %s board: the squad stands on the free hex and a fight is set up',
    (board) => {
      const world = worldOn(board);
      const target = { ...freeBeside(world).coordinates };
      const out = effectOn(world, {
        effectId: 'start-battle',
        target,
        heroId: HERO,
        squad: HEXOBJECT_KEYS.SKELETON_PACK,
      });
      expect(out.tokens.after).toBe(out.tokens.before + 1);
      expect(normalizeTokenIds(out)).toMatchSnapshot();
    },
  );
});
