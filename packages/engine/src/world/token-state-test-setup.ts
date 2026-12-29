import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { CONTENT } from '../content/content-map';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { testItemToken } from '../tokens/item-token-test-setup';
import { EGG } from './two-sided-test-setup';

export const TOKEN_KEYS = (Object.keys(CONTENT) as THexobjectKey[]).sort();
export const SQUAD = TOKEN_KEYS.find((key) => {
  const content = CONTENT[key];
  return content.groupType === EHexobjectGroup.CREATURE && !!content.creature.squad;
})!;

export const stored = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
export const plain = (token: THexobject) => stored(token) as Record<string, unknown>;

export const chest = {
  id: 'chest:1',
  kind: 'chest',
  at: { q: 1, r: -2 },
  contents: [[{ itemKey: 'coins', amount: 4, guaranteed: true }]],
  status: 'full',
};

export interface StateCase {
  readonly kind: THexobjectKey;
  readonly group?: Exclude<EHexobjectGroup, EHexobjectGroup.HERO>;
  readonly field: string;
  readonly value: unknown;
}

const BASE_CASES: readonly StateCase[] = [
  { kind: 'rock', field: 'quantity', value: 3 },
  { kind: 'grave', field: 'container', value: chest },
  { kind: 'axe', field: 'token', value: testItemToken('hero-1', 'item-1', 'axe') },
  { kind: 'rock', field: 'concealed', value: true },
  { kind: EGG, field: 'twoSided', value: { activeFace: 'BACK' } },
];

const GROUP_CASES: readonly StateCase[] = [
  { kind: 'rock', group: EHexobjectGroup.RESOURCE, field: 'isAvailable', value: false },
  { kind: 'tree', group: EHexobjectGroup.RESOURCE, field: 'regrowMs', value: 7 },
  { kind: 'tree', group: EHexobjectGroup.RESOURCE, field: 'regrowAt', value: 1234 },
  { kind: 'rock', group: EHexobjectGroup.RESOURCE, field: 'amount', value: 7 },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'hp', value: 1.5 },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'hpMax', value: 9.5 },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'attack', value: 11 },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'faction', value: 'friendly' },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'visionRange', value: 6 },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'scouted', value: true },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'attempts', value: 2 },
  { kind: SQUAD, group: EHexobjectGroup.CREATURE, field: 'guards', value: 'chest:1' },
  { kind: 'axe', group: EHexobjectGroup.TOOL, field: 'durability', value: 12.5 },
  { kind: 'axe', group: EHexobjectGroup.TOOL, field: 'durabilityMax', value: 80 },
  { kind: 'cave-exit', group: EHexobjectGroup.CONSTRUCTION, field: 'integrity', value: 41 },
  { kind: 'delve-descent', group: EHexobjectGroup.CONSTRUCTION, field: 'isLocked', value: true },
  {
    kind: 'cave-entrance',
    group: EHexobjectGroup.CONSTRUCTION,
    field: 'delveProfileId',
    value: 'silesia-cave-north',
  },
  {
    kind: 'homeland-gate',
    group: EHexobjectGroup.CONSTRUCTION,
    field: 'transitionBoard',
    value: 'silesia-north',
  },
  {
    kind: 'homeland-gate',
    group: EHexobjectGroup.CONSTRUCTION,
    field: 'transitionCrossesDimension',
    value: true,
  },
  { kind: 'sword', group: EHexobjectGroup.EQUIPMENT, field: 'durability', value: 5 },
  { kind: 'sword', group: EHexobjectGroup.EQUIPMENT, field: 'durabilityMax', value: 60 },
];
export const STATE_CASES = [...BASE_CASES, ...GROUP_CASES];

export function edited(
  { kind, group, field }: Pick<StateCase, 'kind' | 'group' | 'field'>,
  value: unknown,
) {
  const token = plain(HexObjectFactory.create('play:t1', kind));
  const target = group ? (token[group] as Record<string, unknown>) : token;
  target[field] = value;
  return token;
}
