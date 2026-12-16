import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../commands/types';
import { heroBotAction } from '../battle/battle-sim-test-setup';
import { BATTLE_RULES } from '../battle/battle-content';
import { applyBattleFixture } from '../battle/battle-fixtures';
import type { BattleAction } from '../battle/battle-commands';
import { projectBattleForViewer } from '../battle/projection';
import { normalizeTokenIds } from '../boards/token-ids-test-setup';
import { EHexActionType } from '../enums/hex-action-type';
import { emptyInventoryState, mintItem } from '../inventory/inventory-state';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { sha256Hex } from '../utils/hash/sha256';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { restoreTestWorldBattle } from './battle-world-test-setup';
import { battleWorld, serverBattleView, type BattleWorldOutcome } from './battle-world';
import { game, HERO, inside, place } from './delve-world-test-setup';
import type { ServerWorld } from './server-world';
import { deserializeWorldDocument, serializeWorldDocument } from './static-board-document';
import type { TravelRun } from './travel-types';
import { actWorld, stepWorld } from './world-commands';
import { testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { participantsOf, fieldOf } from '../battle/participants';
import { servedHidden, servedTop } from './served-tile-test-setup';

type Board = 'static' | 'delve';

const at = (hex: IHexCoordinates | null | undefined) => (hex ? coordinateKey(hex) : null);
const types = (events: DomainEvent[]) => events.map(({ type }) => type);

function runOn(board: Board): TravelRun {
  if (board === 'delve') return inside().run;
  const { run } = game();
  const { locationKey, mapId, heroCoordinates } = run.world;
  run.progress.presence = { locationKey, mapId, coordinates: { ...heroCoordinates! } };
  return run;
}

function reload(world: ServerWorld, now: number): ServerWorld {
  const stored: unknown = JSON.parse(JSON.stringify(serializeWorldDocument(world)));
  return restoreTestWorldBattle(
    world,
    deserializeWorldDocument(stored, { now, sight: NO_GEAR, game: testGame() }),
  );
}

function tokensOf(world: ServerWorld) {
  const json = structuredClone(world.map.toJSON());
  return json.tiles
    .flatMap((tile) =>
      [
        { object: servedTop(tile), hidden: false },
        { object: servedHidden(tile), hidden: true },
      ].flatMap(({ object, hidden }) =>
        object ? [{ at: coordinateKey(tile.coordinates), hidden, id: object.id, object }] : [],
      ),
    )
    .sort((a, b) => a.at.localeCompare(b.at) || Number(a.hidden) - Number(b.hidden));
}

function tokenSummary(world: ServerWorld) {
  const tokens = tokensOf(world);
  const byKey: Record<string, number> = {};
  for (const { object } of tokens)
    byKey[object.hexobjectKey] = (byKey[object.hexobjectKey] ?? 0) + 1;
  return {
    count: tokens.length,
    hidden: tokens.filter(({ hidden }) => hidden).length,
    byKey: Object.fromEntries(Object.entries(byKey).sort(([a], [b]) => a.localeCompare(b))),
    hash: sha256Hex(JSON.stringify(tokens)).slice(0, 16),
  };
}

function freeStep(world: ServerWorld, visited: Set<string>): IHexCoordinates | null {
  const near = new Set(getHexNeighbors(world.heroCoordinates!).map(coordinateKey));
  const free = world.map.tiles
    .filter(
      (tile) =>
        near.has(coordinateKey(tile.coordinates)) &&
        !visited.has(coordinateKey(tile.coordinates)) &&
        tile.isRevealed &&
        tokenIdOn(world.map, tile) === null &&
        tokenIdOn(world.map, tile, 'COVERED') === null &&
        tile.terrain === 'ground',
    )
    .map((tile) => tile.coordinates)
    .sort((a, b) => coordinateKey(a).localeCompare(coordinateKey(b)));
  return free[0] ?? null;
}

function walk(board: Board, steps: number) {
  let run = runOn(board);
  run.progress.knowledge.current = 50;
  const visited = new Set([coordinateKey(run.world.heroCoordinates!)]);
  const rows = [];
  for (let i = 0; i < steps; i++) {
    const target = freeStep(run.world, visited);
    if (!target) break;
    visited.add(coordinateKey(target));
    const out = stepWorld(run, target);
    if (!out.ok) {
      rows.push({ to: at(target), refused: out.code });
      break;
    }
    const moved = out.events.find(({ type }) => type === 'HERO_MOVED');
    rows.push({
      to: at(target),
      events: types(out.events),
      path: ((moved?.payload as { path?: IHexCoordinates[] })?.path ?? []).map(at),
      heroCoordinates: at(out.world.heroCoordinates),
      presence: out.progress.presence && {
        locationKey: out.progress.presence.locationKey,
        mapId: out.progress.presence.mapId,
        cell: at(out.progress.presence.coordinates),
      },
      steps: out.progress.steps,
      will: out.progress.knowledge.current,
      tileDiffs: out.tileDiffs.length,
    });
    run = { ...run, world: out.world, progress: out.progress, inventory: out.inventory };
  }
  return { run, rows };
}

function armed(run: TravelRun): TravelRun {
  const inventory = emptyInventoryState(HERO);
  inventory.equip.weapon = mintItem(inventory, HEXOBJECT_KEYS.SWORD, 1);
  inventory.equip.shield = mintItem(inventory, HEXOBJECT_KEYS.SHIELD, 1);
  return { ...run, inventory };
}

function ok<T extends { ok: boolean }>(outcome: T): Extract<T, { ok: true }> {
  if (!outcome.ok) throw new Error(`refused: ${(outcome as { code?: string }).code}`);
  return outcome as Extract<T, { ok: true }>;
}

function next(run: TravelRun, out: Extract<BattleWorldOutcome, { ok: true }>): TravelRun {
  return { ...run, world: out.world, progress: out.progress, inventory: out.inventory };
}

function engage(board: Board) {
  const run = armed(runOn(board));
  run.progress.knowledge.current = 50;
  const squadAt = place(run.world, HEXOBJECT_KEYS.SKELETON_PACK);
  const squad = tokenOn(
    run.world.map,
    run.world.map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(squadAt))!,
  )!;
  squad.id = run.world.map.mintTokenId() ?? squad.id;
  const squadId = squad.id;
  const attack = ok(
    actWorld(run, {
      heroId: HERO,
      coordinates: squadAt,
      actionType: EHexActionType.ATTACK,
      toolKey: HEXOBJECT_KEYS.HAND,
      now: run.now,
    }),
  );
  return {
    run: { ...run, world: attack.world, progress: attack.progress, inventory: attack.inventory },
    squadAt,
    squadId,
    attackEvents: types(attack.events),
  };
}

function heroPayload(
  run: TravelRun,
): { kind: 'hero'; heroId: string; action: BattleAction } | null {
  const battle = run.world.battle!;
  if (battle.task) {
    const option = battle.task.options.indexOf(battle.task.answer);
    return { kind: 'hero', heroId: HERO, action: { kind: 'answer-task', option } };
  }
  const active = participantsOf(battle).find(({ id }) => id === battle.activeId)!;
  if (active.side === 'enemies' && !battle.reaction) return null;
  const view = projectBattleForViewer(battle, 'heroes');
  const action = heroBotAction(view, BATTLE_RULES);
  const server: BattleAction = action.kind === 'reaction-timeout' ? { kind: 'take-hit' } : action;
  return { kind: 'hero', heroId: HERO, action: server };
}

interface Fight {
  run: TravelRun;
  log: string[];
  views: unknown[];
}

function fight(start: TravelRun, reloads: boolean): Fight {
  let run = next(start, ok(battleWorld(start, { kind: 'start', heroId: HERO })));
  const log: string[] = [];
  const views: unknown[] = [];
  for (let i = 0; i < 400 && !run.world.battle!.outcome; i++) {
    run = { ...run, now: run.now + 1_000 };
    if (reloads) {
      const before = serverBattleView(run.world);
      run = { ...run, world: reload(run.world, run.now) };
      expect(serverBattleView(run.world)).toEqual(before);
    }
    const payload = heroPayload(run) ?? ({ kind: 'run-enemy-turn', heroId: HERO } as const);
    const out = battleWorld(run, payload);
    if (!out.ok) {
      const kind = run.world.battle!.phase === 'defend' ? 'take-hit' : 'end-turn';
      const end = ok(battleWorld(run, { kind: 'hero', heroId: HERO, action: { kind } }));
      log.push(`${payload.kind}:${out.code}`, ...types(end.events));
      run = next(run, end);
    } else {
      log.push(...types(out.events));
      run = next(run, out);
    }
    views.push(serverBattleView(run.world));
  }
  return { run, log, views };
}

function wonAtOnce(start: TravelRun): Fight {
  const run = next(start, ok(battleWorld(start, { kind: 'start', heroId: HERO })));
  const battle = applyBattleFixture(run.world.battle!, { kind: 'finish', outcome: 'victory' });
  return { run: { ...run, world: { ...run.world, battle } }, log: [], views: [] };
}

function settle(board: Board, outcome: 'victory' | 'defeat') {
  const engaged = engage(board);
  const before = tokensOf(engaged.run.world);
  const fought = outcome === 'victory' ? wonAtOnce(engaged.run) : fight(engaged.run, false);
  const battle = fought.run.world.battle!;
  const view = projectBattleForViewer(battle, 'heroes');
  const field = fieldOf(battle);
  const closeAt = { ...fought.run, now: fought.run.now + 1_000 };
  const closed = ok(battleWorld(closeAt, { kind: 'close', heroId: HERO }));
  const after = tokensOf(closed.world);
  const changed = [...new Set([...before, ...after].map(({ at: cell }) => cell))]
    .filter(
      (cell) =>
        JSON.stringify(before.filter((t) => t.at === cell)) !==
        JSON.stringify(after.filter((t) => t.at === cell)),
    )
    .map((cell) => ({
      cell,
      before: before
        .filter((t) => t.at === cell)
        .map(({ id, object }) => ({
          id,
          key: object.hexobjectKey,
          attempts: (object as { creature?: { attempts?: number } }).creature?.attempts,
        })),
      after: after
        .filter((t) => t.at === cell)
        .map(({ id, object }) => ({
          id,
          key: object.hexobjectKey,
          attempts: (object as { creature?: { attempts?: number } }).creature?.attempts,
        })),
    }));
  const closedEvent = closed.events.find(({ type }) => type === 'BATTLE_CLOSED');
  return {
    engaged,
    fought,
    closed,
    record: {
      squadAt: at(engaged.squadAt),
      squadIsToken: engaged.squadId,
      attackEvents: engaged.attackEvents,
      battleId: battle.id,
      creatures: view.creatures.map(({ id, side, kind, hp }) => ({
        id,
        side,
        kind,
        hp,
      })),
      fieldTokens: field.tokens.length,
      fieldTokenIdPrefixes: [...new Set(field.tokens.map(({ id }) => id.split(':')[0]))],
      commands: fought.log.length,
      outcome: battle.outcome,
      closeEvents: types(closed.events),
      battleClosed: closedEvent?.payload,
      sourceBoardChanges: changed,
      tileDiffs: closed.tileDiffs.map(({ tile }) => at(tile.coordinates)),
      worldAfter: {
        mapId: closed.world.mapId,
        battle: closed.world.battle,
        engagement: closed.world.engagement,
        heroCoordinates: at(closed.world.heroCoordinates),
      },
      progress: {
        kills: closed.progress.kills,
        health: closed.progress.health,
        presence: closed.progress.presence && {
          locationKey: closed.progress.presence.locationKey,
          cell: at(closed.progress.presence.coordinates),
        },
      },
      respawn: closed.respawn && {
        locationKey: closed.respawn.destination.locationKey,
        heroCoordinates: at(closed.respawn.destination.heroCoordinates),
      },
    },
  };
}

const BOARDS: Board[] = ['static', 'delve'];

describe.skip('REQ-ACT-01 characterization: the hero moves on a world board', () => {
  it.each(BOARDS)(
    'on a %s board: one step per command, position kept in presence and heroCoordinates',
    (board) => {
      const { run, rows } = walk(board, 5);
      expect(rows.length).toBeGreaterThan(0);
      expect(at(run.progress.presence?.coordinates)).toBe(at(run.world.heroCoordinates));
      expect(normalizeTokenIds(rows)).toMatchSnapshot();
    },
  );

  it.each(BOARDS)('on a %s board: a step onto a token is refused and changes nothing', (board) => {
    const run = runOn(board);
    run.progress.knowledge.current = 50;
    const target = place(run.world, HEXOBJECT_KEYS.SKELETON_PACK);
    const tokens = tokenSummary(run.world);
    const out = stepWorld(run, target);
    expect(out.ok).toBe(false);
    expect(tokenSummary(run.world)).toEqual(tokens);
    expect(
      normalizeTokenIds({ code: out.ok ? null : out.code, events: types(out.events) }),
    ).toMatchSnapshot();
  });
});

describe.skip('REQ-ACT-02 characterization: squad, battle and settlement on the source board', () => {
  it.each(BOARDS)(
    'on a %s board: a won battle (finish fixture) removes the squad token',
    (board) => {
      const { record } = settle(board, 'victory');
      expect(record.outcome).toBe('victory');
      expect(normalizeTokenIds(record)).toMatchSnapshot();
    },
  );

  it.each(BOARDS)(
    'on a %s board: a lost battle played by commands keeps the squad and bumps its attempts',
    (board) => {
      const { record } = settle(board, 'defeat');
      expect(record.outcome).toBe('defeat');
      expect(normalizeTokenIds(record)).toMatchSnapshot();
    },
  );
});

describe.skip('REQ-ACT-03 characterization: a reload in the middle of a battle', () => {
  it.each(BOARDS)(
    'on a %s board: reloading the world before every command changes nothing',
    (board) => {
      const kept = fight(engage(board).run, false);
      const reloaded = fight(engage(board).run, true);
      expect(reloaded.log).toEqual(kept.log);
      expect(reloaded.views).toEqual(kept.views);
      expect({
        commands: kept.views.length,
        outcome: kept.run.world.battle!.outcome,
        hash: sha256Hex(
          JSON.stringify(normalizeTokenIds({ log: kept.log, views: kept.views })),
        ).slice(0, 16),
      }).toMatchSnapshot();
    },
  );
});

describe.skip('REQ-ACT-04 characterization: token state after save and load', () => {
  it.each(BOARDS)('on a %s board: tokens after a walk survive save and load', (board) => {
    const { run } = walk(board, 3);
    const loaded = reload(run.world, run.now);
    expect(tokensOf(loaded)).toEqual(tokensOf(run.world));
    expect(at(loaded.heroCoordinates)).toBe(at(run.world.heroCoordinates));
    expect(normalizeTokenIds(tokenSummary(loaded))).toMatchSnapshot();
  });

  it.each(BOARDS)('on a %s board: tokens after a settled battle survive save and load', (board) => {
    const won = settle(board, 'victory').closed.world;
    const lost = settle(board, 'defeat').closed.world;
    const results = [won, lost].map((world) => {
      const loaded = reload(world, 0);
      return {
        same: JSON.stringify(tokensOf(loaded)) === JSON.stringify(tokensOf(world)),
        before: tokenSummary(world),
        after: tokenSummary(loaded),
      };
    });
    expect(normalizeTokenIds(results)).toMatchSnapshot();
  });
});
