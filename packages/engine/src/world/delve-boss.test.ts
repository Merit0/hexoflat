import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { measureBoard } from '../boards/measure-board';
import { delveProfileOf } from '../content/delves';
import { currentLevelOf, delveStatus } from '../delves/delve-record';
import { grantDelveKey } from '../delves/delve-keys';
import { EHexActionType } from '../enums/hex-action-type';
import { grantToDraft } from '../inventory/apply-stock';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { projectWorldForClient } from './client-projection';
import { battleWorld } from './battle-world';
import * as delveBoss from './delve-boss';
import {
  freeBeside,
  HERO,
  inside,
  rich,
  standBeside,
  through,
  types,
} from './delve-world-test-setup';
import { openPortalWorld, enterPortalWorld } from './portal-world';
import { deserializeWorld, serializeWorld } from './server-world';
import { travelWorld, type TravelRun } from './travel';
import { actWorld } from './world-commands';
import { hexDistance } from '../utils/hex-utils';
import { testGame } from './game-boards-test-setup';
import { tokenOn } from './token-commands';
import { participantsOf, setHp } from '../battle/participants';
import { servedHidden, servedTop } from './served-tile-test-setup';

const {
  BONE_COURT,
  CAVE_EXIT,
  DELVE_DESCENT,
  DELVE_EXIT_PORTAL,
  HAND,
  LONE_SKELETON,
  RETURN_PORTAL,
  RETURN_SCROLL,
  STONE_WALL,
} = HEXOBJECT_KEYS;

function bossLevel() {
  const table = inside('silesia-cave-south');
  let { run } = table;
  while (currentLevelOf(run.progress.delves!.records[table.gate.id]).kind !== 'boss')
    ({ run } = through(table, rich(run), DELVE_DESCENT));
  return { ...table, run };
}

function win(run: TravelRun, squad: typeof BONE_COURT | typeof LONE_SKELETON = BONE_COURT) {
  const at = standBeside(run.world, squad);
  const attack = actWorld(run, {
    heroId: HERO,
    coordinates: at,
    actionType: EHexActionType.ATTACK,
    toolKey: HAND,
    now: run.now,
  });
  if (!attack.ok) throw new Error(attack.code);
  const started = battleWorld({ ...run, ...attack }, { kind: 'start', heroId: HERO });
  if (!started.ok) throw new Error(started.code);
  const battle = started.world.battle!;
  for (const creature of participantsOf(battle))
    if (creature.side === 'enemies') setHp(creature, 0);
  battle.outcome = 'victory';
  battle.phase = 'ended';
  const closed = battleWorld({ ...run, ...started }, { kind: 'close', heroId: HERO });
  if (!closed.ok) throw new Error(closed.code);
  const next: TravelRun = { ...run, ...closed };
  return { run: next, closed };
}

function exitEvent(events: { type: string; payload: unknown }[]) {
  return events.find(({ type }) => type === 'DELVE_CLOSED')?.payload;
}

describe('the boss exit', () => {
  it.skip('REQ-DELVE-015 only the boss victory reveals an accessible exit portal and saves the victory', () => {
    const table = bossLevel();
    let { run } = table;
    const hidden = run.world.map.tiles.find(
      (tile) => tokenOn(run.world.map, tile, 'COVERED')?.hexobjectKey === DELVE_EXIT_PORTAL,
    )!;
    expect(tokenOn(run.world.map, hidden)?.hexobjectKey).toBe(STONE_WALL);
    expect(
      projectWorldForClient(serializeWorld(run.world), 'PLAYER').map.tiles.some(
        (tile) => (servedHidden(tile) ?? servedTop(tile))?.hexobjectKey === DELVE_EXIT_PORTAL,
      ),
    ).toBe(false);
    expect(travelWorld(run, { kind: 'gate', coordinates: hidden.coordinates })).toMatchObject({
      ok: false,
      code: 'NOT_A_GATE',
    });

    const other = win(run, LONE_SKELETON);
    run = other.run;
    expect(types(other.closed)).not.toContain('DELVE_BOSS_DEFEATED');
    expect(run.progress.delves!.records[table.gate.id].bossDefeated).toBe(false);
    const { closed } = win(run);
    expect(types(closed)).toContain('DELVE_BOSS_DEFEATED');
    expect(
      closed.events.find(
        ({ type, payload }) =>
          type === 'EFFECT_APPLIED' &&
          (payload as { effectId: string }).effectId === 'reveal-object',
      )?.payload,
    ).toEqual({ effectId: 'reveal-object', target: hidden.coordinates });
    expect(
      closed.tileDiffs.find(({ coordinates }) => hexDistance(coordinates, hidden.coordinates) === 0)
        ?.tile,
    ).toMatchObject({
      hexobject: { hexobjectKey: DELVE_EXIT_PORTAL },
      isRevealed: true,
    });
    expect(closed.progress.delves!.records[table.gate.id]).toMatchObject({
      status: 'OPEN',
      bossDefeated: true,
    });
    const loaded = deserializeWorld(serializeWorld(closed.world), run.now, testGame());
    expect(
      measureBoard(loaded.map, CAVE_EXIT).stepsToObject[DELVE_EXIT_PORTAL],
    ).toBeGreaterThanOrEqual(0);
    expect(
      projectWorldForClient(serializeWorld(loaded), 'PLAYER').map.tiles.filter(
        (tile) => servedTop(tile)?.hexobjectKey === DELVE_EXIT_PORTAL,
      ),
    ).toHaveLength(1);
  });

  it.skip('REQ-DELVE-004 the free boss portal returns to the same entrance and releases only that delve', () => {
    const table = bossLevel();
    const { run } = win(table.run);
    const ids = run.progress.delves!.records[table.gate.id].levels.map(({ mapId }) => mapId);
    const items = { current: run.inventory, events: [] };
    expect(grantDelveKey(items, ids[0]!)).toBe(true);
    expect(grantDelveKey(items, 'other-delve')).toBe(true);
    run.inventory = items.current;
    run.progress.knowledge.current = 0;
    const out = through(table, run, DELVE_EXIT_PORTAL).out;
    expect(out.destination.locationKey).toBe('silesia');
    expect(hexDistance(out.destination.heroCoordinates!, table.gate.coordinates)).toBe(1);
    expect(out.removed).toEqual(ids);
    expect(out.progress.knowledge.current).toBe(0);
    expect(exitEvent(out.events)).toMatchObject({ reason: 'BOSS', closedUntilDay: 2 });
    expect(delveStatus(out.progress.delves, table.gate.id, 1)).toBe('CLOSED');
    expect(delveStatus(out.progress.delves, table.gate.id, 2)).toBe('FREE');
    expect(out.inventory.bag.flatMap((item) => item?.delveMapId ?? [])).toEqual(['other-delve']);
  });
});

describe('leaving a delve after boss victory', () => {
  it.skip('REQ-DELVE-004 ascending keeps the victory and walking out closes the delve with BOSS', () => {
    const table = bossLevel();
    let { run } = win(table.run);
    const ids = run.progress.delves!.records[table.gate.id].levels.map(({ mapId }) => mapId);
    while (currentLevelOf(run.progress.delves!.records[table.gate.id]).index > 0) {
      const up = through(table, run, CAVE_EXIT);
      expect(up.out.removed).toEqual([]);
      expect(up.run.progress.delves!.records[table.gate.id].bossDefeated).toBe(true);
      run = up.run;
    }
    const { out } = through(table, run, CAVE_EXIT);
    expect(out.removed).toEqual(ids);
    expect(exitEvent(out.events)).toMatchObject({ reason: 'BOSS' });
  });

  it.skip('REQ-DELVE-004 exiting through a Return Scroll after victory closes the delve and leaves no return gate', () => {
    const table = bossLevel();
    const { run } = win(table.run);
    const ids = run.progress.delves!.records[table.gate.id].levels.map(({ mapId }) => mapId);
    const items = { current: run.inventory, events: [] };
    expect(grantToDraft(items, RETURN_SCROLL, 1, 'dev')).toBe(true);
    run.inventory = items.current;
    run.progress.knowledge.skills = { a_crest: 1, a_teleport: 6 };
    const target = freeBeside(run.world).coordinates;
    const opened = openPortalWorld(run, target);
    if (!opened.ok) throw new Error(opened.code);
    expect(opened.progress.delves!.records[table.gate.id].status).toBe('OPEN');
    const arrived = enterPortalWorld({ ...run, ...opened });
    if (!arrived.ok) throw new Error(arrived.code);
    expect(arrived.destination.locationKey).toBe('camping');
    expect(arrived.progress.portal).toBeNull();
    expect(
      arrived.destination.map.tiles.some(
        (tile) => tokenOn(arrived.destination.map, tile)?.hexobjectKey === RETURN_PORTAL,
      ),
    ).toBe(false);
    expect(arrived.removed).toEqual(ids);
    expect(exitEvent(arrived.events)).toMatchObject({ reason: 'BOSS' });
  });
});

it.skip('REQ-DELVE-015 recognizes the boss of a built level after the profile changes', () => {
  const { run } = bossLevel();
  const profile = delveProfileOf('silesia-cave-south');
  const original = profile.boss.squad;
  try {
    profile.boss.squad = LONE_SKELETON;
    const { closed } = win(run);
    expect(types(closed)).toContain('DELVE_BOSS_DEFEATED');
  } finally {
    profile.boss.squad = original;
  }
});

describe('REQ-GEN-LEG-01: the boss level has no legacy migration', () => {
  it('delve-boss.ts exports only the victory and the exit reveal, and names no stone wall or bone court', () => {
    expect(Object.keys(delveBoss).sort()).toEqual(['revealBossExit', 'wonDelveBoss']);
    const source = readFileSync(new URL('./delve-boss.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/STONE_WALL|BONE_COURT/);
  });

  it.skip('an older boss level with an open exit portal loads as saved, with no cover put on the portal', () => {
    const { run } = bossLevel();
    const raw = serializeWorld(run.world);
    raw.descriptor = { ...run.world.descriptor!, version: 2 };
    const portal = raw.map.tiles.find(
      (tile) => servedHidden(tile)?.hexobjectKey === DELVE_EXIT_PORTAL,
    )!;
    Object.assign(portal, { hexobject: servedHidden(portal) });
    Reflect.deleteProperty(portal, 'hiddenObject');
    const loaded = deserializeWorld(structuredClone(raw), run.now, testGame());
    const tile = loaded.map.tiles.find(
      ({ coordinates }) => hexDistance(coordinates, portal.coordinates!) === 0,
    )!;
    expect(tokenOn(loaded.map, tile)?.hexobjectKey).toBe(DELVE_EXIT_PORTAL);
    expect(tokenOn(loaded.map, tile, 'COVERED')).toBeNull();
    expect(serializeWorld(loaded).map).toEqual(raw.map);
  });
});
