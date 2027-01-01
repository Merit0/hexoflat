import type { ContainerState } from '../containers/container';
import type { ItemToken } from '../tokens/token-schema';
import { THexobjectKey } from '../registry/hexobjects-registry';

export type THexobjectGroup = EHexobjectGroup;
export type THexCollision = EHexCollision;

export const EQUIP_SLOTS = [
  'weapon',
  'shield',
  'armor',
  'gloves',
  'helm',
  'boots',
  'ring',
  'amulet',
] as const;

export type TEquipSlot = (typeof EQUIP_SLOTS)[number];

export interface ITraitable<TTraits> {
  traits: TTraits;
}

export interface ILootTraits {
  stackable?: boolean;
  maxStack?: number;
  stackKey?: THexobjectKey;
  weightKG: number;
}

export const TOKEN_FACES = ['FRONT', 'BACK'] as const;
export type TokenFace = (typeof TOKEN_FACES)[number];

export interface IBackState {
  construction: Partial<
    Pick<
      IConstruction,
      'integrity' | 'delveProfileId' | 'transitionBoard' | 'transitionCrossesDimension'
    >
  >;
}

export type TBackOutcome =
  { readonly type: 'TOKEN'; readonly hexobjectKey: THexobjectKey } | { readonly type: 'EMPTY' };

export interface IBackLifecycle {
  readonly consumeOn: 'SUCCESSFUL_RETURN';
}

export interface ITwoSidedState {
  activeFace: TokenFace;
  outcome?: TBackOutcome;
  lifecycle?: IBackLifecycle;
  back?: IBackState;
}

export interface IBaseHexobject {
  id: string;
  hexobjectKey: THexobjectKey;
  groupType: THexobjectGroup;
  isInteractable: boolean;
  spritePath?: string;
  description?: string;
  collision: THexCollision;
  alwaysVisible?: boolean;
  concealed?: true;
  twoSided?: ITwoSidedState;
  tileBackground?: string;
  quantity?: number;
  container?: ContainerState;
  token?: ItemToken;
}

export interface ILoot extends ITraitable<ILootTraits> {
  name?: string;
  amount?: number;
  tokenType?: IItemTokenType;
  traits: ILootTraits;
}

export interface ISquad {
  members: string[];
  watcher: boolean;
  boss: boolean;
  battlefieldBiome: 'crypt';
  tableRule: string;
}

export interface ICreature {
  name: string;
  hp: number;
  hpMax: number;
  attack: number;
  faction?: 'neutral' | 'enemy' | 'friendly';
  visionRange?: number;
  squad?: ISquad;
  scouted?: boolean;
  guards?: string;
  attempts?: number;
}

export interface ITool {
  attackMultiplier?: number;
  defense?: number;
  tokenType?: IItemTokenType;
  capabilities: {
    canPickup?: boolean;
    canEnter?: boolean;
    canUse?: boolean;
    canOpen?: boolean;
    canAttack?: boolean;
    canBlock?: boolean;
    canScout?: boolean;
  };

  traits: {
    weightKG: number;
  };
}

export interface IConstruction {
  integrity: number;
  isLocked?: boolean;
  chestType?: EChestType;
  lootTableId?: string;
  delveProfileId?: string;
  transitionBoard?: string;
  transitionCrossesDimension?: true;
}

export interface IWeapon {
  attackMultiplier?: number;
  radius?: number;
}

export interface IEquipment {
  durability: number;
  durabilityMax: number;
  defense?: number;
  shields?: number;
  hearts?: number;
  tokenType?: IItemTokenType;
  capabilities?: {
    canAttack?: boolean;
    canBlock?: boolean;
  };
  traits?: {
    weightKG?: number;
  };
}

export type THexobjectPrototype =
  | (Omit<IBaseHexobject, 'id'> & { groupType: EHexobjectGroup.RESOURCE })
  | (Omit<IBaseHexobject, 'id'> & { groupType: EHexobjectGroup.LOOT; loot: ILoot })
  | (Omit<IBaseHexobject, 'id'> & { groupType: EHexobjectGroup.CREATURE; creature: ICreature })
  | (Omit<IBaseHexobject, 'id'> & { groupType: EHexobjectGroup.HERO })
  | (Omit<IBaseHexobject, 'id'> & { groupType: EHexobjectGroup.TOOL; tool: ITool })
  | (Omit<IBaseHexobject, 'id'> & {
      groupType: EHexobjectGroup.CONSTRUCTION;
      construction: IConstruction;
    })
  | (Omit<IBaseHexobject, 'id'> & {
      groupType: EHexobjectGroup.EQUIPMENT;
      equipment: IEquipment;
      weapon?: IWeapon;
    });

export type THexobject =
  | (IBaseHexobject & { groupType: EHexobjectGroup.RESOURCE })
  | (IBaseHexobject & { groupType: EHexobjectGroup.LOOT; loot: ILoot })
  | (IBaseHexobject & { groupType: EHexobjectGroup.CREATURE; creature: ICreature })
  | (IBaseHexobject & { groupType: EHexobjectGroup.HERO })
  | (IBaseHexobject & { groupType: EHexobjectGroup.TOOL; tool: ITool })
  | (IBaseHexobject & { groupType: EHexobjectGroup.CONSTRUCTION; construction: IConstruction })
  | (IBaseHexobject & {
      groupType: EHexobjectGroup.EQUIPMENT;
      equipment: IEquipment;
      weapon?: IWeapon;
    });

export enum EHexobjectGroup {
  RESOURCE = 'resource',
  CREATURE = 'creature',
  TOOL = 'tool',
  CONSTRUCTION = 'construction',
  LOOT = 'loot',
  EQUIPMENT = 'equipment',
  HERO = 'hero',
}

export enum ETokenType {
  GLOOM = 'gloom',
  IDOL = 'idol',
  SPARK = 'spark',
  ALIEN = 'alien',
}

export interface IItemTokenType {
  kind: ETokenType;
  boss?: boolean;
}

export enum EChestType {
  LOOT = 'loot',
  STASH = 'stash',
}

export enum EHexCollision {
  NONE = 'none',
  SOLID = 'solid',
  TRIGGER = 'trigger',
  OVERLAY = 'overlay',
}
