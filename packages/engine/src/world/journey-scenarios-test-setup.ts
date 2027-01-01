import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import {
  acrossEdge,
  reload,
  surfaceTable,
  throughEntrance,
  throughGate,
  visitTable,
  type JourneyRow,
  type JourneyTable,
} from './journey-matrix-test-setup';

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

const { CAMPING_ENTRANCE, CAVE_EXIT, HOMELAND_GATE } = HEXOBJECT_KEYS;

export const JOURNEY_SCENARIOS: readonly JourneyScenario[] = [
  scenario('surface: gates and edge exits', surfaceTable, (t) => [
    throughGate(t, 'gate silesia > camp', CAMPING_ENTRANCE),
    throughGate(t, 'gate camp > silesia', HOMELAND_GATE),
    acrossEdge(t, 'edge silesia > east', 17),
    acrossEdge(t, 'edge east > silesia', 0),
  ]),
  scenario(
    'visit: enter, reload, leave, enter again',
    () => visitTable(),
    (t) => [
      reload(t, 'entered level 0'),
      reload(t, 'reload mid-visit'),
      throughGate(t, 'visit exit 0 > silesia', CAVE_EXIT),
      throughEntrance(t, 'enter again after leaving'),
    ],
  ),
];
