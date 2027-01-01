import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import type { EHexActionType } from '../enums/hex-action-type';
import { coordinateKey } from '../utils/hex-utils';
import { createKnowledgeState } from '../knowledge/state';
import type { HexEngineState } from '../commands/apply-command';
import { applyCommand } from '../commands/apply-command';
import { startSquadAction, type SquadStart } from './apply-squad';
import { createContext } from '../commands/command-test-context';
import type { DomainEvent } from '../commands/types';
import { exploreCells } from '../world/exploration-test-setup';
import { fixtureTokenId } from '../world/token-ids-test-setup';
import { putTestToken, testBoard } from '../world/game-boards-test-setup';
import { HexObjectFactory } from '../factory/hex-object-factory';

export const HERO = 'hero-1';

export interface FixtureOptions {
  squads: { key: THexobjectKey; at: IHexCoordinates }[];
  hero: IHexCoordinates;
  hidden?: IHexCoordinates[];
}

export function squadWorld(options: FixtureOptions): HexEngineState {
  const map = testBoard({ id: 'test', width: 9, height: 9 });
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

export function squadAction(
  state: HexEngineState,
  actionType: EHexActionType,
  at: IHexCoordinates,
): SquadStart {
  return startSquadAction(state, state.map.tileAt(at)!, { heroId: HERO, actionType, now: 1000 });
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
