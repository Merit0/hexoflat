import { NO_GEAR } from '../map/hero-fog-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { HERO, SEED } from './delve-world-test-setup';
import {
  acrossEdge,
  bossTable,
  die,
  flee,
  holdKey,
  loseLevel,
  openScroll,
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
import { liftHero } from './hero-presence-test-setup';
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

const { CAMPING_ENTRANCE, CAVE_EXIT, DELVE_DESCENT, DELVE_EXIT_PORTAL, HOMELAND_GATE } =
  HEXOBJECT_KEYS;

function orphanTable(): JourneyTable {
  const table = surfaceTable();
  const cave = createServerWorld('cave', 'cave-1', SEED, HERO, NO_GEAR, testGame());
  liftHero(table.run.world, HERO);
  table.save(cave);
  table.run = { ...table.run, world: cave };
  return table;
}

function descended(open: () => JourneyTable, key = false): () => JourneyTable {
  return () => {
    const table = open();
    throughGate(table, 'descend fresh 0 > 1', DELVE_DESCENT);
    if (key) holdKey(table);
    return table;
  };
}

export const JOURNEY_SCENARIOS: readonly JourneyScenario[] = [
  scenario(
    'surface: gates, edge exits, a Return Scroll there and back, death',
    surfaceTable,
    (t) => [
      throughGate(t, 'gate silesia > camp', CAMPING_ENTRANCE),
      throughGate(t, 'gate camp > silesia', HOMELAND_GATE),
      acrossEdge(t, 'edge silesia > east', 17),
      acrossEdge(t, 'edge east > silesia', 0),
      scrollOut(t, 'scroll silesia > camp'),
      portalBack(t, 'portal camp > silesia'),
      die(t, 'death silesia > camp'),
      die(t, 'death camp > camp'),
    ],
  ),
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
  scenario('boss victory: the exit portal', bossTable, (t) => [
    throughGate(t, 'boss portal > silesia', DELVE_EXIT_PORTAL),
  ]),
  scenario('boss victory: a Return Scroll', bossTable, (t) => [
    scrollOut(t, 'scroll after boss > camp'),
  ]),
  scenario('flee from a battle in a visit', descended(visitTable, true), (t) => [
    flee(t, 'flee level 1 > camp, key held'),
  ]),
  scenario(
    'death in a visit with a Return Scroll portal open',
    () => {
      const table = descended(visitTable, true)();
      openScroll(table);
      return table;
    },
    (t) => [die(t, 'death level 1 > camp, portal open, key held')],
  ),
  scenario(
    'death in the camp after a teleport out of a visit',
    descended(visitTable, true),
    (t) => [
      scrollOut(t, 'scroll level 1 > camp, key held'),
      die(t, 'death camp > camp, visit open'),
      throughGate(t, 'gate camp > silesia after death', HOMELAND_GATE),
      throughEntrance(t, 'entrance resumes level 1 after death in camp'),
    ],
  ),
  scenario(
    'a level whose document is lost sends the hero to the camp',
    descended(visitTable),
    (t) => [loseLevel(t, 'lost level 1 > camp')],
  ),
  scenario('the way up of a level that belongs to no visit', orphanTable, (t) => [
    throughGate(t, 'orphan level up > silesia', CAVE_EXIT),
  ]),
];
