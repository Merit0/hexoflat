export type TGameEventType = 'INFO' | 'ACTION' | 'LOOT' | 'BATTLE' | 'MAP' | 'NAVIGATION';

export interface IWorldMapPort {
  combatActive: boolean;
}

export interface IActionContext {
  worldMap: IWorldMapPort;
}
