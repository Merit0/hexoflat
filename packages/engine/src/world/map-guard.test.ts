import { describe, expect, it } from 'vitest';
import {
  MAP_BOUND_WORLD_COMMANDS,
  WORLD_COMMAND_SCHEMAS,
  type TWorldCommandType,
} from '../aggregates/world-player-commands';
import { EHexActionType } from '../enums/hex-action-type';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { MAP_MISMATCH, mapRefusal } from './map-guard';

const HERO = 'hero-1';
const MAP = 'map-a';
const hex = { columnIndex: 2, rowIndex: 3 };

const payloads: Record<(typeof MAP_BOUND_WORLD_COMMANDS)[number], Record<string, unknown>> = {
  WORLD_MOVE_TO: { target: hex },
  REQUEST_EFFORT_STEP: { target: hex },
  ANSWER_EFFORT_STEP: { challengeId: 'effort:hero-1:1', answer: 12 },
  WORLD_ACTION: {
    coordinates: hex,
    actionType: EHexActionType.TAKE,
    toolKey: HEXOBJECT_KEYS.HAND,
  },
  WORLD_INTERACT: { toolId: 'hero-1:hand:weapon', targetId: 'map-a:2:3', action: 'ENTER' },
  WORLD_EXPIRE_PORTAL: { originId: 'play:t1' },
  WORLD_TRAVEL: { via: { kind: 'exit' } },
};

const parse = (type: TWorldCommandType, payload: Record<string, unknown>) =>
  WORLD_COMMAND_SCHEMAS[type].safeParse({ type, payload: { heroId: HERO, ...payload } }).success;

describe('world commands name the map they expect (MAPFIX-2)', () => {
  it('REQ-TOOL-WEAR-10: WORLD_ACTION refuses client-provided durability', () => {
    const payload = { ...payloads.WORLD_ACTION, expectedMapId: MAP };
    const tool = { dragging: true, hover: hex, active: HEXOBJECT_KEYS.HAND };
    expect(parse('WORLD_ACTION', { ...payload, client: { tool } })).toBe(true);
    expect(
      parse('WORLD_ACTION', {
        ...payload,
        client: { tool: { ...tool, durability: { current: 50, max: 100 } } },
      }),
    ).toBe(false);
  });

  it('REQ-GATE-020 WORLD_ACTION no longer accepts ENTER', () => {
    const payload = { ...payloads.WORLD_ACTION, expectedMapId: MAP };

    expect(parse('WORLD_ACTION', { ...payload, actionType: EHexActionType.ENTER })).toBe(false);
  });

  it.each(MAP_BOUND_WORLD_COMMANDS)(
    'REQ-1: %s is refused by the schema without expectedMapId',
    (type) => {
      expect(parse(type, payloads[type])).toBe(false);
      expect(parse(type, { ...payloads[type], expectedMapId: MAP })).toBe(true);
    },
  );

  it.each(MAP_BOUND_WORLD_COMMANDS)('REQ-1: %s is refused with an empty expectedMapId', (type) => {
    expect(parse(type, { ...payloads[type], expectedMapId: '' })).toBe(false);
  });

  it('leaves WORLD_ENTER as it was: no expectedMapId accepted', () => {
    expect(parse('WORLD_ENTER', { locationKey: 'camping' })).toBe(true);
    expect(parse('WORLD_ENTER', { locationKey: 'camping', expectedMapId: MAP })).toBe(false);
  });

  it('refuses a command for another map than the one the hero stands on', () => {
    const presence = { mapId: MAP };
    expect(mapRefusal(presence, { payload: { heroId: HERO, expectedMapId: MAP } })).toBeNull();
    expect(mapRefusal(presence, { payload: { heroId: HERO, expectedMapId: 'map-b' } })).toBe(
      MAP_MISMATCH,
    );
  });

  it('leaves commands without a map and heroes without a place to the other checks', () => {
    expect(mapRefusal({ mapId: MAP }, { payload: { heroId: HERO, locationKey: 'camping' } })).toBe(
      null,
    );
    expect(mapRefusal(null, { payload: { heroId: HERO, expectedMapId: MAP } })).toBeNull();
    expect(mapRefusal(undefined, { payload: { heroId: HERO, expectedMapId: MAP } })).toBeNull();
  });
});
