import { describe, expect, it } from 'vitest';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { HERO, SEED } from './delve-world-test-setup';
import {
  acrossEdge,
  bossTable,
  die,
  flee,
  holdKey,
  openScroll,
  loseLevel,
  portalBack,
  reload,
  scrollOut,
  surfaceTable,
  throughEntrance,
  throughGate,
  visitTable,
} from './journey-matrix-test-setup';
import { createServerWorld } from './server-world';

const { CAMPING_ENTRANCE, CAVE_EXIT, DELVE_DESCENT, DELVE_EXIT_PORTAL, HOMELAND_GATE } =
  HEXOBJECT_KEYS;

describe('REQ-JR-01 every board change lands on the same board, cell and side effects', () => {
  it('REQ-JR-01 surface: gates, edge exits, a Return Scroll there and back, death', () => {
    const table = surfaceTable();
    expect([
      throughGate(table, 'gate silesia > camp', CAMPING_ENTRANCE),
      throughGate(table, 'gate camp > silesia', HOMELAND_GATE),
      acrossEdge(table, 'edge silesia > east', 17),
      acrossEdge(table, 'edge east > silesia', 0),
      scrollOut(table, 'scroll silesia > camp'),
      portalBack(table, 'portal camp > silesia'),
      die(table, 'death silesia > camp'),
      die(table, 'death camp > camp'),
    ]).toMatchSnapshot();
  });

  it('REQ-JR-01 visit: enter, descend, level up, leave, enter again', () => {
    const table = visitTable();
    expect([
      reload(table, 'entered level 0'),
      throughGate(table, 'descend fresh 0 > 1', DELVE_DESCENT),
      throughGate(table, 'level up 1 > 0', CAVE_EXIT),
      throughGate(table, 'descend built 0 > 1', DELVE_DESCENT),
      reload(table, 'reload mid-visit'),
      throughGate(table, 'level up 1 > 0 again', CAVE_EXIT),
      throughGate(table, 'visit exit 0 > silesia', CAVE_EXIT),
      throughEntrance(table, 'enter again after leaving'),
    ]).toMatchSnapshot();
  });

  it('REQ-JR-01 Return Scroll out of a visit and back through the camp portal', () => {
    const table = visitTable();
    expect([
      throughGate(table, 'descend fresh 0 > 1', DELVE_DESCENT),
      scrollOut(table, 'scroll level 1 > camp'),
      reload(table, 'reload in camp after teleport out'),
      portalBack(table, 'portal camp > level 1'),
    ]).toMatchSnapshot();
  });

  it('REQ-JR-01 teleported out, walked away from the camp portal, entered again', () => {
    const table = visitTable();
    expect([
      throughGate(table, 'descend fresh 0 > 1', DELVE_DESCENT),
      scrollOut(table, 'scroll level 1 > camp'),
      throughGate(table, 'gate camp > silesia closes the portal', HOMELAND_GATE),
      throughEntrance(table, 'entrance resumes level 1'),
    ]).toMatchSnapshot();
  });

  it('REQ-JR-01 boss victory: the exit portal', () => {
    const table = bossTable();
    expect([throughGate(table, 'boss portal > silesia', DELVE_EXIT_PORTAL)]).toMatchSnapshot();
  });

  it('REQ-JR-01 boss victory: a Return Scroll', () => {
    const table = bossTable();
    expect([scrollOut(table, 'scroll after boss > camp')]).toMatchSnapshot();
  });

  it('REQ-JR-01 flee from a battle in a visit', () => {
    const table = visitTable();
    throughGate(table, 'descend fresh 0 > 1', DELVE_DESCENT);
    holdKey(table);
    expect([flee(table, 'flee level 1 > camp, key held')]).toMatchSnapshot();
  });

  it('REQ-JR-01 death in a visit with a Return Scroll portal open', () => {
    const table = visitTable();
    throughGate(table, 'descend fresh 0 > 1', DELVE_DESCENT);
    holdKey(table);
    openScroll(table);
    expect([die(table, 'death level 1 > camp, portal open, key held')]).toMatchSnapshot();
  });

  it('REQ-JR-01 death in the camp after a teleport out of a visit', () => {
    const table = visitTable();
    throughGate(table, 'descend fresh 0 > 1', DELVE_DESCENT);
    holdKey(table);
    expect([
      scrollOut(table, 'scroll level 1 > camp, key held'),
      die(table, 'death camp > camp, visit open'),
      throughGate(table, 'gate camp > silesia after death', HOMELAND_GATE),
      throughEntrance(table, 'entrance resumes level 1 after death in camp'),
    ]).toMatchSnapshot();
  });

  it('REQ-JR-01 a level whose document is lost sends the hero to the camp', () => {
    const table = visitTable();
    throughGate(table, 'descend fresh 0 > 1', DELVE_DESCENT);
    expect([loseLevel(table, 'lost level 1 > camp')]).toMatchSnapshot();
  });

  it('REQ-JR-01 the way up of a level that belongs to no visit', () => {
    const table = surfaceTable();
    const cave = createServerWorld('cave', 'cave-1', SEED, HERO, NO_GEAR);
    table.save(cave);
    table.run = { ...table.run, world: cave };
    expect([throughGate(table, 'orphan level up > silesia', CAVE_EXIT)]).toMatchSnapshot();
  });
});
