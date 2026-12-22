import { assembleHexMapModel } from '../boards/hex-map-assembly';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { EHexActionType } from '../enums/hex-action-type';
import { coordinateKey } from '../utils/hex-utils';
import { createKnowledgeState } from '../knowledge/state';
import type { HexEngineState } from '../commands/apply-command';
import { applyCommand } from '../commands/apply-command';
import { createContext } from '../commands/command-test-context';
import type { DomainEvent } from '../commands/types';
import { exploreCells } from '../world/exploration-test-setup';
import { fixtureTokenId } from '../world/token-ids-test-setup';
import { putTestToken, testTokens } from '../world/game-boards-test-setup';
import { HexObjectFactory } from '../factory/hex-object-factory';

export const HERO = 'hero-1';

export interface FixtureOptions {
  squads: { key: THexobjectKey; at: IHexCoordinates }[];
  hero: IHexCoordinates;
  hidden?: IHexCoordinates[];
  will?: number;
}

export function squadWorld(options: FixtureOptions): HexEngineState {
  const map = testTokens().adopt(
    assembleHexMapModel({
      boardId: 'test',
      mapId: 'test',
      boardColumns: 9,
      boardRows: 9,
      background: '',
      cellAt: () => ({ exists: true }),
    }),
  );
  for (const { key, at } of options.squads)
    putTestToken(map, map.tileAt(at)!, HexObjectFactory.create(fixtureTokenId(key, at), key));
  const hidden = new Set((options.hidden ?? []).map(coordinateKey));
  exploreCells(
    map,
    ...map.cells
      .map(({ coordinates }) => coordinates)
      .filter((at) => !hidden.has(coordinateKey(at))),
  );
  const knowledge = createKnowledgeState(HERO);
  knowledge.current = options.will ?? 20;
  return {
    map,
    heroes: {
      [HERO]: {
        id: HERO,
        controlledBy: null,
        coordinates: { ...options.hero },
        heroSteps: 0,
      },
    },
    knowledge,
    knowledgeContext: {
      locationKey: 'cave',
      mapId: 'cave',
      willZone: 'paid',
      combatActive: false,
      moving: false,
      atBook: false,
    },
  };
}

export function idAt(key: THexobjectKey, at: IHexCoordinates): string {
  return `${coordinateKey(at)}:${key}`;
}

export function hexAction(
  state: HexEngineState,
  actionType: EHexActionType,
  at: IHexCoordinates,
  now = 1000,
  toolKey: string = HEXOBJECT_KEYS.HAND,
): DomainEvent[] {
  return applyCommand(
    state,
    {
      type: 'START_HEX_ACTION',
      payload: { heroId: HERO, coordinates: at, actionType, toolKey, now },
    },
    createContext(),
  ).events;
}

export function moveHero(state: HexEngineState, target: IHexCoordinates): DomainEvent[] {
  return applyCommand(
    state,
    { type: 'MOVE_HERO', payload: { heroId: HERO, target } },
    createContext(),
  ).events;
}

export function eventTypes(events: DomainEvent[]): string[] {
  return events.map((e) => e.type);
}

export function rejection(events: DomainEvent[]): string | undefined {
  const squad = events.find((e) => e.type === 'SQUAD_REJECTED');
  if (squad) return (squad.payload as { reason?: string }).reason;
  const will = events.find((e) => e.type === 'WILL_REJECTED');
  return (will?.payload as { reason?: string } | undefined)?.reason;
}
