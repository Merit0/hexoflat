import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { DELVE_PROFILES } from '../content/delves';
import { emptyDelves, openDelve } from '../delves/delve-record';
import { grantToDraft } from '../inventory/apply-stock';
import { emptyInventoryState } from '../inventory/inventory-state';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { placeReturnPortal } from '../portal/portal-placement';
import { installQuestEntrances } from '../quests/world-entrances';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { stepDelveEntryPuzzle } from './delve-entry-puzzle';
import type { GameBoards } from './game-boards';
import { productionGame } from './game-boards-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import { openPortalWorld } from './portal-world';
import { SaveDocumentInvalidError } from './save-document-error';
import type { ServerWorld } from './server-world';
import { deserializeWorldDocument, serializeWorldDocument } from './static-board-document';
import { tokenIdOn, tokensOnBoard } from './token-commands';

const HERO = 'hero-1';

function heldTokens(game: GameBoards, map: HexMapModel) {
  return {
    store: tokensOnBoard(map).length,
    registry: game.tokens.ids().length,
    placed: game.tokenEvents.peek().filter(({ type }) => type === 'TOKEN_PLACED').length,
  };
}

const NOTHING_HELD = { store: 0, registry: 0, placed: 0 };

function productionWorld(locationKey: 'silesia' | 'cave' = 'cave') {
  const game = productionGame();
  const world = createServerWorld(locationKey, `${locationKey}-map`, 'seed', HERO, NO_GEAR, game);
  return { game, world };
}

function tileAt(world: ServerWorld, at: IHexCoordinates): HexTileModel {
  return world.map.cells.find(
    ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(at),
  )!;
}

function freeBeside(world: ServerWorld): IHexCoordinates {
  return getHexNeighbors(world.heroCoordinates!).find((hex) => {
    const tile = tileAt(world, hex);
    return !!tile && tile.terrain === 'ground' && tokenIdOn(world.map, tile) === null && !tile.exit;
  })!;
}

describe('BE-0a the croupier refuses world tokens while no token kind is enabled', () => {
  it('C1-1 a quest entrance places no marker on the board', () => {
    const { game, world } = productionWorld('silesia');
    const progress = emptyProgressState(HERO);
    progress.quests.active.push({ questId: 'seeker-1', progress: 0, state: 'active' });

    installQuestEntrances(world, progress);

    expect(heldTokens(game, world.map)).toEqual(NOTHING_HELD);
  });

  it('C1-2 a Return Scroll portal places no portal token', () => {
    const { game, world } = productionWorld();
    const progress = emptyProgressState(HERO);
    progress.knowledge.skills = { a_crest: 1, a_teleport: 6 };
    const draft = { current: emptyInventoryState(HERO), events: [] as never[] };
    grantToDraft(draft, HEXOBJECT_KEYS.RETURN_SCROLL, 2, 'dev');
    const run = { world, progress, inventory: draft.current, heroId: HERO, now: 1_000 };

    openPortalWorld(run, freeBeside(world));

    expect(heldTokens(game, world.map)).toEqual(NOTHING_HELD);
  });

  it('C1-3 a camp portal places no portal token', () => {
    const { game, world } = productionWorld();

    placeReturnPortal(world.map, freeBeside(world));

    expect(heldTokens(game, world.map)).toEqual(NOTHING_HELD);
  });
});

describe('BE-0a the croupier refuses quest, delve and dev tokens while no token kind is enabled', () => {
  it('C1-7 a lost secret path places no enemy', () => {
    const { game, world } = productionWorld();
    const origin = world.heroCoordinates!;
    const [first, wrong, right] = getHexNeighbors(origin).filter((hex) => !!tileAt(world, hex));
    tileAt(world, wrong).secretPathNumber = { value: 7, hint: false };
    world.entryPuzzle = {
      kind: 'secret-path',
      origin,
      descent: first,
      trail: [first, right],
      terms: [1, 2],
      rule: { kind: 'arith', start: 1, step: 1 },
      hintSteps: 1,
      solved: 1,
    };
    const { record } = openDelve(emptyDelves(), {
      heroId: HERO,
      entranceId: 'silesia.10-3',
      secret: 'be-0a',
      profile: DELVE_PROFILES[0],
    });

    stepDelveEntryPuzzle(world, record, first, wrong);

    expect(heldTokens(game, world.map)).toEqual(NOTHING_HELD);
  });
});

describe('BE-0a a saved regrowth timer places nothing', () => {
  it('B5 a saved document whose cell holds a regrowth timer fails as an invalid save', () => {
    const { world } = productionWorld();
    const document = serializeWorldDocument(world) as { board: { cells: Record<string, object> } };
    const [key] = Object.keys(document.board.cells);
    document.board.cells[key] = {
      ...document.board.cells[key],
      resourceSpawner: {
        proto: { hexobjectKey: HEXOBJECT_KEYS.TREE },
        regrowMs: 1,
        nextSpawnAt: 0,
        enabled: true,
      },
    };

    const load = () =>
      deserializeWorldDocument(document, { sight: NO_GEAR, game: productionGame() });

    expect(load).toThrow(SaveDocumentInvalidError);
  });
});
