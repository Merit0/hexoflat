import type { IInventoryDraft } from '../inventory/apply-stock';
import type HexMapModel from '../map/models/hex-map-model';

export type TGameEventType = 'INFO' | 'ACTION' | 'LOOT' | 'BATTLE' | 'MAP' | 'NAVIGATION';

export interface IHeroToolPort {
  clearResolvedActions: () => void;
  stopTool: () => void;
}

export interface IHeroPort {
  hero: { name: string };
}

export interface IEventsPort {
  push: (actorName: string, message: string, type?: TGameEventType) => void;
}

export interface IWorldMapPort {
  combatActive: boolean;
}

export interface IActionContext {
  map: HexMapModel;
  now: number;
  heroToolStore: IHeroToolPort;
  hero: IHeroPort;
  inventory: IInventoryDraft;
  events: IEventsPort;
  worldMap: IWorldMapPort;
}
