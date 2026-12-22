import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import {
  closedVisitBoards,
  journeyOf,
  type Journey,
  type JourneyFrame,
  type JourneyState,
} from './journey';

const at = (hex: IHexCoordinates | null) => (hex ? `${hex.columnIndex},${hex.rowIndex}` : '-');

function frameText({ board, mapId, cell, owner }: JourneyFrame): string {
  return `${board}${mapId ? `#${mapId}` : ''}@${at(cell)} ${owner}`;
}

describe('REQ-JR-10 a closed visit deletes exactly its own VISIT boards', () => {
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
      originTokenId: 'orphan:t1',
      campTokenId: 'camping:t1',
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
  'packages/engine/src/portal/apply-portal.ts': 'removes both portal objects of a closed pair',
  'packages/engine/src/portal/portal-state.ts': 'drops the link of a portal to a lost level',
  'packages/engine/src/world/portal-world.ts': 'places the portal object on the camp board',
  'packages/engine/src/knowledge/reducer.ts': 'board of a Will session, not a journey',
  'packages/engine/src/aggregates/execute-progress-command.ts':
    'Will rules count a hero with no presence as on the home board',
  'apps/web/src/composables/use-presence-route.ts':
    'a hero with no presence is held on the home board',
  'apps/web/src/services/world/presence-location.ts':
    'a hero with no presence is held on the home board',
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
