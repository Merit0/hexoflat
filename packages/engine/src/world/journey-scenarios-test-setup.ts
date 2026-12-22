import { NO_GEAR } from '../map/hero-fog-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { HERO, SEED } from './delve-world-test-setup';
import {
  acrossEdge,
  portalBack,
  reload,
  scrollOut,
  surfaceTable,
  throughEntrance,
  throughGate,
  visitTable,
  type JourneyRow,
  type JourneyTable,
} from './journey-matrix-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import { testGame } from './game-boards-test-setup';

export interface JourneyScenario {
  name: string;
  play: () => { table: JourneyTable; rows: JourneyRow[] };
}

function scenario(
  name: string,
  open: () => JourneyTable,
  rows: (table: JourneyTable) => JourneyRow[],
): JourneyScenario {
  return {
    name,
    play: () => {
      const table = open();
      return { table, rows: rows(table) };
    },
  };
}

const { CAMPING_ENTRANCE, CAVE_EXIT, DELVE_DESCENT, HOMELAND_GATE } = HEXOBJECT_KEYS;

function orphanTable(): JourneyTable {
  const table = surfaceTable();
  const cave = createServerWorld('cave', 'cave-1', SEED, HERO, NO_GEAR, testGame());
  table.save(cave);
  table.run = { ...table.run, world: cave };
  return table;
}

export const JOURNEY_SCENARIOS: readonly JourneyScenario[] = [
  scenario('surface: gates, edge exits, a Return Scroll there and back', surfaceTable, (t) => [
    throughGate(t, 'gate silesia > camp', CAMPING_ENTRANCE),
    throughGate(t, 'gate camp > silesia', HOMELAND_GATE),
    acrossEdge(t, 'edge silesia > east', 17),
    acrossEdge(t, 'edge east > silesia', 0),
    scrollOut(t, 'scroll silesia > camp'),
    portalBack(t, 'portal camp > silesia'),
  ]),
  scenario(
    'visit: enter, descend, level up, leave, enter again',
    () => visitTable(),
    (t) => [
      reload(t, 'entered level 0'),
      throughGate(t, 'descend fresh 0 > 1', DELVE_DESCENT),
      throughGate(t, 'level up 1 > 0', CAVE_EXIT),
      throughGate(t, 'descend built 0 > 1', DELVE_DESCENT),
      reload(t, 'reload mid-visit'),
      throughGate(t, 'level up 1 > 0 again', CAVE_EXIT),
      throughGate(t, 'visit exit 0 > silesia', CAVE_EXIT),
      throughEntrance(t, 'enter again after leaving'),
    ],
  ),
  scenario(
    'Return Scroll out of a visit and back through the camp portal',
    () => visitTable(),
    (t) => [
      throughGate(t, 'descend fresh 0 > 1', DELVE_DESCENT),
      scrollOut(t, 'scroll level 1 > camp'),
      reload(t, 'reload in camp after teleport out'),
      portalBack(t, 'portal camp > level 1'),
    ],
  ),
  scenario(
    'teleported out, walked away from the camp portal, entered again',
    () => visitTable(),
    (t) => [
      throughGate(t, 'descend fresh 0 > 1', DELVE_DESCENT),
      scrollOut(t, 'scroll level 1 > camp'),
      throughGate(t, 'gate camp > silesia closes the portal', HOMELAND_GATE),
      throughEntrance(t, 'entrance resumes level 1'),
    ],
  ),
  scenario('the way up of a level that belongs to no visit', orphanTable, (t) => [
    throughGate(t, 'orphan level up > silesia', CAVE_EXIT),
  ]),
];
