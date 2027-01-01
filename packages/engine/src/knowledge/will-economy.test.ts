import { describe, expect, it } from 'vitest';
import { deserializeState, serializeState } from '../commands/snapshot';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { ContentDefinitionSchema, CONTENT } from '../content';
import { MapRegistry } from '../registry/world-map-registry';
import { applyKnowledgeCommand } from './reducer';
import { createKnowledgeState } from './state';
import { grantWill } from './will';
import { KNOWLEDGE_RULES, stepCost } from './math';
import { willZoneCharges } from './will-zone';
import type { KnowledgeContext } from './commands';
import { testBoard, testGame } from '../world/game-boards-test-setup';

const paid: KnowledgeContext = {
  locationKey: 'silesia',
  willZone: 'paid',
  mapId: 'world',
  combatActive: false,
  moving: false,
  atBook: false,
};

describe('Will economy', () => {
  it('starts a fresh hero full: the starting Will equals the capacity', () => {
    const fresh = createKnowledgeState('hero');
    expect(fresh.current).toBe(KNOWLEDGE_RULES.startingWill);
    expect(fresh.current).toBe(fresh.capacity);
  });

  it('charges steps in paid zones only, never in free zones or combat', () => {
    expect(willZoneCharges({ willZone: 'paid', combatActive: false })).toBe(true);
    expect(willZoneCharges({ willZone: 'free', combatActive: false })).toBe(false);
    expect(willZoneCharges({ willZone: 'paid', combatActive: true })).toBe(false);
    expect(MapRegistry.get('camping').willZone).toBe('free');
    expect(MapRegistry.get('silesia').willZone ?? 'paid').toBe('paid');
    expect(stepCost(paid)).toBe(KNOWLEDGE_RULES.worldStepCost);
  });

  it('emits WILL_SPENT for a paid step and WILL_REJECTED when Will is short', () => {
    const state = createKnowledgeState('hero');
    state.current = 1;
    const step = (): ReturnType<typeof applyKnowledgeCommand> =>
      applyKnowledgeCommand(
        state,
        {
          type: 'KNOWLEDGE',
          payload: {
            heroId: 'hero',
            revision: state.revision,
            action: { kind: 'step', target: { columnIndex: 1, rowIndex: 2 } },
          },
        },
        paid,
      );
    expect(step()).toContainEqual({
      type: 'WILL_SPENT',
      payload: { heroId: 'hero', amount: 1, reason: 'step', ref: '1:2', balanceAfter: 0 },
    });
    const rejected = step();
    expect(rejected[0].type).toBe('KNOWLEDGE_REJECTED');
    expect(rejected).toContainEqual({
      type: 'WILL_REJECTED',
      payload: { heroId: 'hero', reason: 'INSUFFICIENT_WILL', ref: '1:2' },
    });
    expect(state.current).toBe(0);
  });
});

describe('Will-priced actions', () => {
  it('grants Will only through grantWill, capped by capacity', () => {
    const state = createKnowledgeState('hero');
    state.current = state.capacity - 3;
    const events = grantWill(state, 10, { kind: 'hall', ref: 's1' });
    expect(events).toEqual([
      {
        type: 'WILL_GRANTED',
        payload: {
          heroId: 'hero',
          amount: 3,
          source: { kind: 'hall', ref: 's1' },
          balanceAfter: state.capacity,
        },
      },
    ]);
    expect(grantWill(state, 5, { kind: 'item', ref: 'x' })).toEqual([]);
  });

  it('loads an old snapshot payload and keeps priced content valid', () => {
    const map = testBoard({ id: 'old', width: 1, height: 1 });
    const payload = serializeState({ map, heroes: {} });
    expect(deserializeState(payload, testGame()).knowledge).toBeUndefined();
    const cave = CONTENT[HEXOBJECT_KEYS.CAVE_ENTRANCE];
    for (const bad of [-1, 6, 1.5]) {
      const actions = { ENTER: { ...cave.actions!.ENTER, willCost: bad } };
      expect(ContentDefinitionSchema.safeParse({ ...cave, actions }).success).toBe(false);
    }
  });
});

describe('stale Hall lessons', () => {
  it('drops a Hall lesson bound to a rebuilt camp map when the book is opened again', () => {
    const state = createKnowledgeState('hero');
    state.current = 10;
    const camp: KnowledgeContext = {
      ...paid,
      locationKey: 'camping',
      willZone: 'free',
      mapId: 'camp-1',
      atBook: true,
    };
    const send = (context: KnowledgeContext, kind: 'start' | 'open') =>
      applyKnowledgeCommand(
        state,
        {
          type: 'KNOWLEDGE',
          payload: {
            heroId: 'hero',
            revision: state.revision,
            action: kind === 'start' ? { kind, mode: 'hall', seed: 's' } : { kind },
          },
        },
        context,
      )[0].type;
    expect(send(camp, 'start')).toBe('KNOWLEDGE_CHANGED');
    expect(send({ ...camp, mapId: 'camp-2' }, 'open')).toBe('KNOWLEDGE_CHANGED');
    expect(state.session).toBeNull();
  });
});
