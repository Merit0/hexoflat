import { describe, expect, it } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { emptyProgressState } from '../aggregates/progress-state';
import { battleFieldFromLooks } from '../battle/battle-layout-test-setup';
import { battleBoardMapId, boardOfBattle, setField } from '../battle/battle-field';
import { BATTLE_RULES } from '../battle/battle-content';
import {
  hexagonBoard,
  TEST_TOKEN_SECRET,
  testBattleStart,
} from '../battle/battle-entry-test-setup';
import { hero, skeleton } from '../battle/battle-test-setup';
import { openAction, putObject, runOf } from '../chests/chest-test-setup';
import { buildHero } from '../commands/command-test-context';
import { DELVE_PROFILES } from '../content/delves';
import { emptyDelves, openDelve } from '../delves/delve-record';
import { applyEffectsCommand } from '../effects/apply-effects';
import { SpawnResourceFeature } from '../features/resource-features/spawn-resource-feature';
import { grantToDraft } from '../inventory/apply-stock';
import { emptyInventoryState } from '../inventory/inventory-state';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { placeReturnPortal } from '../portal/portal-placement';
import { placeSeekerChest, placeSeekerLoot } from '../quests/seeker-board-tokens';
import { installQuestEntrances } from '../quests/world-entrances';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { stepDelveEntryPuzzle } from './delve-entry-puzzle';
import type { GameBoards } from './game-boards';
import { productionGame, testCell, testGame } from './game-boards-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import { openPortalWorld } from './portal-world';
import { SaveDocumentInvalidError } from './save-document-error';
import type { ServerWorld } from './server-world';
import { deserializeWorldDocument, serializeWorldDocument } from './static-board-document';
import { tokenIdOn, tokensOnBoard } from './token-commands';
import { applyWorldFixture } from './world-fixtures';
import { actWorld } from './world-commands';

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
  return world.map.tiles.find(
    ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(at),
  )!;
}

function freeBeside(world: ServerWorld): IHexCoordinates {
  return getHexNeighbors(world.heroCoordinates!).find((hex) => {
    const tile = tileAt(world, hex);
    return !!tile && tile.terrain === 'ground' && tokenIdOn(world.map, tile) === null && !tile.exit;
  })!;
}

function battleSetup() {
  const field = battleFieldFromLooks(battleBoardMapId('b1'), hexagonBoard(3, { '9:7': 'wall' }));
  const creatures = [
    hero({ columnIndex: 9, rowIndex: 8 }),
    skeleton('s1', { columnIndex: 11, rowIndex: 8 }),
  ];
  return {
    game: productionGame(),
    setup: { id: 'b1', seed: 'seed', field, creatures, tokenSecret: TEST_TOKEN_SECRET },
  };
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

  it('C1-4 a due regrowth places no resource token', () => {
    const { game, world } = productionWorld();
    tileAt(world, freeBeside(world)).resourceSpawner = {
      proto: { hexobjectKey: HEXOBJECT_KEYS.TREE },
      regrowMs: 1,
      nextSpawnAt: 0,
      enabled: true,
    };

    new SpawnResourceFeature(world.map).spawn(1_000);

    expect(heldTokens(game, world.map)).toEqual(NOTHING_HELD);
  });
});

describe('BE-0a the croupier refuses battle tokens while no token kind is enabled', () => {
  it('C1-5 a battle start places no participant and no prop on the battle board', () => {
    const { game, setup } = battleSetup();

    const { battle } = testBattleStart(setup, BATTLE_RULES, game);

    expect(heldTokens(game, boardOfBattle(battle))).toEqual(NOTHING_HELD);
  });

  it('C1-5 a battle field reset places no prop on the battle board', () => {
    const { game, setup } = battleSetup();
    const { battle } = testBattleStart(setup, BATTLE_RULES, game);

    setField(battle, setup.field);

    expect(heldTokens(game, boardOfBattle(battle))).toEqual(NOTHING_HELD);
  });
});

describe('BE-0a the croupier refuses quest, delve and dev tokens while no token kind is enabled', () => {
  it('C1-6 a Seeker chest and its loot place no token', () => {
    const { game, world } = productionWorld();
    const at = freeBeside(world);

    placeSeekerChest(world.map, at);
    placeSeekerLoot(world.map, { hex: at, itemKey: HEXOBJECT_KEYS.COINS, amount: 3 });

    expect(heldTokens(game, world.map)).toEqual(NOTHING_HELD);
  });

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

  it('C1-8 the dev fixture places no token', () => {
    const { game, world } = productionWorld();

    applyWorldFixture(world, { kind: 'place-hexobject', key: HEXOBJECT_KEYS.HEALTH_BOTTLE });

    expect(heldTokens(game, world.map)).toEqual(NOTHING_HELD);
  });
});

describe('BE-0a saved regrowth timers, chest loot and effects place nothing', () => {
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
      deserializeWorldDocument(document, { now: 1_000, sight: NO_GEAR, game: productionGame() });

    expect(load).toThrow(SaveDocumentInvalidError);
  });

  it('BE-0a an opened chest places no loot token while loot is not enabled', () => {
    const game = testGame(new Set([EHexobjectGroup.CONSTRUCTION]));
    const world = createServerWorld('cave', 'cave-map', 'chest-seed', HERO, NO_GEAR, game);
    const chest = freeBeside(world);
    putObject(world, chest, HEXOBJECT_KEYS.CHEST);
    game.tokenEvents.drain();

    actWorld(runOf(world), openAction(chest));

    expect(heldTokens(game, world.map)).toEqual({ store: 1, registry: 1, placed: 0 });
  });

  it('BE-0a a start-battle effect places no squad', () => {
    const game = productionGame();
    const map = game.tokens.adopt(new HexMapModel());
    map.tokenIds = { boardId: 'effect-board', next: 1 };
    const target = { columnIndex: 2, rowIndex: 1 };
    const leader = buildHero({ coordinates: { columnIndex: 1, rowIndex: 1 } });
    const state = { map, heroes: { [leader.id]: leader }, engagement: undefined };
    map.tiles = [Object.assign(testCell(), { coordinates: target })];

    applyEffectsCommand(state, {
      type: 'APPLY_EFFECTS',
      payload: {
        effects: [
          {
            effectId: 'start-battle',
            target,
            heroId: leader.id,
            squad: HEXOBJECT_KEYS.SKELETON_PACK,
          },
        ],
      },
    });

    expect(heldTokens(game, map)).toEqual(NOTHING_HELD);
  });
});
