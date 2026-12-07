import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { isDelveLocation } from '../registry/location-key';
import { hexDistance } from '../utils/hex-utils';
import type { JourneyStep } from './journey-matrix-test-setup';
import { JOURNEY_SCENARIOS } from './journey-scenarios-test-setup';
import {
  closedVisitBoards,
  homeOf,
  journeyOf,
  journeyTop,
  levelUpOf,
  portalTargetOf,
  visitExitOf,
  type Journey,
  type JourneyFrame,
  type JourneyState,
} from './journey';

const { CAVE_EXIT, DELVE_EXIT_PORTAL } = HEXOBJECT_KEYS;

const at = (hex: IHexCoordinates | null) => (hex ? `${hex.columnIndex},${hex.rowIndex}` : '-');

function frameText({ board, mapId, cell, owner }: JourneyFrame): string {
  return `${board}${mapId ? `#${mapId}` : ''}@${at(cell)} ${owner}`;
}

function returnTarget({ via, gate, before }: JourneyStep): JourneyFrame | null {
  switch (via) {
    case 'DEATH':
    case 'FLEE':
    case 'LOST':
      return homeOf(before);
    case 'SCROLL':
    case 'PORTAL':
      return portalTargetOf(before);
    case 'GATE':
      if (gate === DELVE_EXIT_PORTAL) return visitExitOf(before);
      if (gate === CAVE_EXIT) return levelUpOf(before) ?? visitExitOf(before);
      return null;
    default:
      return null;
  }
}

function landsBeside(step: JourneyStep, target: JourneyFrame): boolean {
  const { via, landed } = step;
  const anchored = via === 'GATE' || via === 'PORTAL';
  if (!anchored || !target.cell || !landed.cell || isDelveLocation(target.board)) return true;
  return hexDistance(target.cell, landed.cell) === 1;
}

const played = JOURNEY_SCENARIOS.map(({ name, play }) => ({ name, trail: play().table.trail }));

describe('REQ-JR-08 journeyOf is the hero journey on every matrix row', () => {
  for (const { name, trail } of played)
    it(`REQ-JR-08 ${name}`, () => {
      for (const step of trail) {
        const top = journeyTop(step.after);
        expect(top.board, step.path).toBe(step.landed.board);
        expect([null, step.landed.mapId], step.path).toContain(top.mapId);
        expect(homeOf(step.after).board, step.path).toBe('camping');
        if (step.via === 'RELOAD') expect(step.after, step.path).toEqual(step.before);
        const target = returnTarget(step);
        if (!target) continue;
        expect(target.board, step.path).toBe(step.landed.board);
        expect([null, step.landed.mapId], step.path).toContain(target.mapId);
        expect(landsBeside(step, target), step.path).toBe(true);
      }
      expect(
        trail.map(({ path, before, after }) => ({
          path,
          before: before.map(frameText),
          after: after.map(frameText),
        })),
      ).toMatchSnapshot();
    });
});

describe('REQ-JR-10 a closed visit deletes exactly its own VISIT boards', () => {
  it('REQ-JR-10 every matrix step deletes the levels of the visits it closed and never a WORLD board', () => {
    const steps = played.flatMap(({ trail }) => trail);
    expect(steps.some(({ removed }) => removed.length > 0)).toBe(true);
    for (const step of steps) {
      const removed = step.removed.map(({ mapId }) => mapId);
      const closed = step.visitsBefore.filter((mapId) => !step.visitsAfter.includes(mapId));
      const orphan = !step.visitsBefore.includes(step.from) ? [step.from] : [];
      expect(
        step.removed.every(({ owner }) => owner === 'VISIT'),
        step.path,
      ).toBe(true);
      expect(removed, step.path).toEqual(expect.arrayContaining(closed));
      const extra = removed.filter((mapId) => !closed.includes(mapId));
      expect(
        extra.every((mapId) => orphan.includes(mapId)),
        step.path,
      ).toBe(true);
      expect(
        removed.filter((mapId) => step.visitsAfter.includes(mapId)),
        step.path,
      ).toEqual([]);
    }
  });

  const level = (mapId: string) => ({ mapId, owner: 'VISIT' as const });
  const camp = {
    locationKey: 'camping' as const,
    mapId: 'camp-1',
    coordinates: { columnIndex: 7, rowIndex: 5 },
  };
  const nothingHeld: JourneyState = { presence: camp, portal: null };

  it('REQ-JR-10 never deletes a WORLD board, even when nothing holds it', () => {
    expect(closedVisitBoards([], { mapId: 'silesia-1', owner: 'WORLD' }, nothingHeld)).toEqual([]);
  });

  it('REQ-JR-10 deletes a departed VISIT board nothing holds, once', () => {
    expect(closedVisitBoards(['a', 'b'], level('b'), nothingHeld)).toEqual(['a', 'b']);
    expect(closedVisitBoards([], level('lost'), nothingHeld)).toEqual(['lost']);
  });

  it('REQ-JR-10 keeps a departed VISIT board the journey still returns to', () => {
    const portal = {
      originLocationKey: 'cave' as const,
      originMapId: 'orphan',
      originHex: { columnIndex: 3, rowIndex: 3 },
      campHex: { columnIndex: 8, rowIndex: 7 },
    };
    expect(closedVisitBoards([], level('orphan'), { presence: camp, portal })).toEqual([]);
  });
});

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const ROOTS = ['packages/engine/src', 'apps/api/src', 'apps/web/src'];
const TEST_FILE = /\.(test|spec)\.ts$|-test-setup\.ts$|[\\/]test-support[\\/]/;
const RETURN_TARGET =
  /\b(delveEntranceLocation|delveEntranceHex)\(|RESPAWN_LOCATION|\?\?\s*(CAMP_LOCATION|HOME_LOCATION)\b|\b(loadStored|create|surfaceWorld)\([^)]*\b(CAMP_LOCATION|HOME_LOCATION)\b|\.originMapId\b|\.originHex\b|\.campHex\b|\.arrivalNear\b/;

const JUSTIFIED: Record<string, string> = {
  'packages/engine/src/world/journey.ts': 'journeyOf, the one source of return targets',
  'packages/engine/src/delves/delve-record.ts': 'reads the board and hex out of an entrance id',
  'packages/engine/src/portal/portal-rules.ts':
    'checks that the adjacent portal is the hero pair; the target comes from journeyOf',
  'packages/engine/src/portal/apply-portal.ts': 'removes both portal objects of a closed pair',
  'packages/engine/src/world/portal-world.ts': 'places the portal object on the camp board',
  'packages/engine/src/world/respawn-world.ts': 'drops the portal link of a lost level',
  'packages/engine/src/knowledge/reducer.ts': 'board of a Will session, not a journey',
  'packages/engine/src/aggregates/execute-progress-command.ts':
    'Will rules count a hero with no presence as on the home board',
  'apps/web/src/composables/use-portal.ts': 'portal exit animation on the served board',
  'apps/web/src/composables/use-presence-route.ts':
    'a hero with no presence is held on the home board',
  'apps/web/src/services/world/presence-location.ts':
    'a hero with no presence is held on the home board',
  'apps/web/src/stores/camp-respawn-action.ts': 'route of a defeat answer without a travel',
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === 'node_modules' ? [] : sourceFiles(path);
    return /\.(ts|vue)$/.test(entry) && !TEST_FILE.test(path) ? [path] : [];
  });
}

describe('REQ-JR-09 every return target comes from journeyOf', () => {
  it('REQ-JR-09 only journeyOf and the justified files name a return target', () => {
    const naming = ROOTS.flatMap((root) => sourceFiles(join(REPO, root)))
      .filter((path) => RETURN_TARGET.test(readFileSync(path, 'utf8')))
      .map((path) => relative(REPO, path).split('\\').join('/'))
      .sort();
    expect(naming).toEqual(Object.keys(JUSTIFIED).sort());
  });

  it('REQ-JR-09 a hero with no presence has only the home board', () => {
    const journey: Journey = journeyOf({ presence: null, portal: null });
    expect(journey.map(frameText)).toEqual(['camping@- WORLD']);
  });
});
