import { z } from 'zod';
import {
  EHexCollision,
  EHexobjectGroup,
  TOKEN_FACES,
  type THexobject,
  type THexobjectPrototype,
} from '../abstraction/hexobject-abstraction';
import { containerStateSchema } from '../containers/container';
import { backKindFailures } from '../content/back-face-rules';
import { backOf, getPrototype } from '../content/content-accessors';
import { isContentKey, TOKEN_UNKNOWN_KEY } from '../content/content-keys';
import { CONTENT } from '../content/content-map';
import {
  backLifecycleSchema,
  backOutcomeSchema,
  constructionSchema,
  creatureSchema,
  equipmentSchema,
  lootSchema,
  toolSchema,
} from '../content/content-schema';
import { leadsToDelve } from '../content/delves/validate-delves';
import { TransitionOverridesSchema } from '../content/transition-contract';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { squadInstanceSchema } from '../squads/squad-instance';
import { itemTokenSchema } from '../tokens/token-schema';
import { normalizeHealthValue } from '../utils/combat/health-format';
import { assignedOutcomeOf } from './back-outcome';

const constructionState = constructionSchema
  .pick({ integrity: true, isLocked: true })
  .extend({ delveProfileId: z.string().min(1), ...TransitionOverridesSchema.shape })
  .partial();

const backStateSchema = z.strictObject({
  construction: constructionState.omit({ isLocked: true }).strict(),
});

export const TOKEN_STATE = {
  quantity: z.number().int().min(1).optional(),
  container: containerStateSchema.optional(),
  token: itemTokenSchema.optional(),
  concealed: z.literal(true).optional(),
  twoSided: z
    .strictObject({
      activeFace: z.enum(TOKEN_FACES),
      outcome: backOutcomeSchema.optional(),
      back: backStateSchema.optional(),
      lifecycle: backLifecycleSchema.optional(),
    })
    .optional(),
};

export const GROUP_STATE = {
  [EHexobjectGroup.LOOT]: z.object({}),
  [EHexobjectGroup.CREATURE]: creatureSchema
    .pick({ attack: true, faction: true, visionRange: true })
    .extend({
      hp: z.number().transform((hp) => normalizeHealthValue(hp)),
      hpMax: z.number().transform((hpMax) => normalizeHealthValue(hpMax, 0.1)),
      ...squadInstanceSchema.shape,
    })
    .partial(),
  [EHexobjectGroup.TOOL]: z.object({}),
  [EHexobjectGroup.CONSTRUCTION]: constructionState,
  [EHexobjectGroup.EQUIPMENT]: equipmentSchema
    .pick({ durability: true, durabilityMax: true })
    .partial(),
};

type StatefulGroup = keyof typeof GROUP_STATE;

function hasGroupState(groupType: EHexobjectGroup): groupType is StatefulGroup {
  return Object.hasOwn(GROUP_STATE, groupType);
}

export function groupFieldsOf(groupType: EHexobjectGroup): object | null {
  return hasGroupState(groupType) ? GROUP_STATE[groupType].shape : null;
}

const GROUP_DEFINITION = {
  [EHexobjectGroup.LOOT]: lootSchema,
  [EHexobjectGroup.CREATURE]: creatureSchema,
  [EHexobjectGroup.TOOL]: toolSchema,
  [EHexobjectGroup.CONSTRUCTION]: constructionSchema,
  [EHexobjectGroup.EQUIPMENT]: equipmentSchema,
};

const SAVED_TOKEN = {
  id: z.string().min(1),
  hexobjectKey: z.custom<THexobjectKey>(isContentKey, { message: TOKEN_UNKNOWN_KEY }),
  isInteractable: z.boolean(),
  collision: z.enum(EHexCollision),
  ...TOKEN_STATE,
};

const tokenRecordSchema = z.discriminatedUnion('groupType', [
  z.object({ ...SAVED_TOKEN, groupType: z.literal(EHexobjectGroup.HERO) }),
  z.object({ ...SAVED_TOKEN, groupType: z.literal(EHexobjectGroup.RESOURCE) }),
  z.object({
    ...SAVED_TOKEN,
    groupType: z.literal(EHexobjectGroup.LOOT),
    loot: GROUP_STATE.loot.optional(),
  }),
  z.object({
    ...SAVED_TOKEN,
    groupType: z.literal(EHexobjectGroup.CREATURE),
    creature: GROUP_STATE.creature.optional(),
  }),
  z.object({
    ...SAVED_TOKEN,
    groupType: z.literal(EHexobjectGroup.TOOL),
    tool: GROUP_STATE.tool.optional(),
  }),
  z.object({
    ...SAVED_TOKEN,
    groupType: z.literal(EHexobjectGroup.CONSTRUCTION),
    construction: GROUP_STATE.construction.optional(),
  }),
  z.object({
    ...SAVED_TOKEN,
    groupType: z.literal(EHexobjectGroup.EQUIPMENT),
    equipment: GROUP_STATE.equipment.optional(),
  }),
]);

export interface TokenStateDelta {
  readonly state?: Readonly<Record<string, unknown>>;
  readonly cleared?: readonly string[];
}

export function tokenStateDeltaIssues(
  hexobjectKey: THexobjectKey,
  { state = {}, cleared = [] }: TokenStateDelta,
): string[] {
  const { groupType } = getPrototype(hexobjectKey);
  if (groupType === EHexobjectGroup.HERO) return ['a hero is no drawn token'];
  const ownGroup = hasGroupState(groupType)
    ? { [groupType]: GROUP_STATE[groupType].strict().optional() }
    : {};
  const checked = z.strictObject({ ...TOKEN_STATE, ...ownGroup }).safeParse(state);
  const groupFields = groupFieldsOf(groupType) ?? {};
  const written = state[groupType];
  const wrongCleared = cleared.filter(
    (field, index) =>
      !Object.hasOwn(groupFields, field) ||
      cleared.indexOf(field) !== index ||
      (isObject(written) && Object.hasOwn(written, field)),
  );
  return [
    ...(checked.error?.issues.map(({ path, message }) => `${path.join('.')}: ${message}`) ?? []),
    ...wrongCleared.map((field) => `cleared field: ${field}`),
  ];
}

export type SavedToken = z.infer<typeof tokenRecordSchema>;

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function ownsItsLock(token: THexobjectPrototype): boolean {
  return (
    token.groupType === EHexobjectGroup.CONSTRUCTION &&
    (!!token.construction.chestType || token.hexobjectKey === HEXOBJECT_KEYS.DELVE_DESCENT)
  );
}

function unknownFields(source: object, known: readonly object[]): string[] {
  return Object.entries(source)
    .filter(([field, value]) => value !== undefined && !known.some((k) => Object.hasOwn(k, field)))
    .map(([field]) => field);
}

function unknownTokenFields(raw: unknown): string[] {
  if (!isObject(raw) || !('hexobjectKey' in raw) || !isContentKey(raw.hexobjectKey)) return [];
  const prototype = getPrototype(raw.hexobjectKey);
  const own = unknownFields(raw, [SAVED_TOKEN, prototype]);
  const { groupType } = prototype;
  if (!hasGroupState(groupType)) return own;
  const group = Object.entries(raw).find(([field]) => field === String(groupType))?.[1];
  if (!isObject(group)) return own;
  const known = [GROUP_STATE[groupType].shape, GROUP_DEFINITION[groupType].shape];
  return [...own, ...unknownFields(group, known).map((field) => `${groupType}.${field}`)];
}

function twoSidedIssue({ hexobjectKey, twoSided }: SavedToken): string | null {
  if (!twoSided) return null;
  const declared = backOf(hexobjectKey);
  if (!declared) return 'a single-sided token has no active face';
  const { activeFace, outcome, back, lifecycle } = twoSided;
  if (outcome && declared.type !== 'POOL') return 'a fixed back has no outcome';
  if (
    outcome?.type === 'TOKEN' &&
    backKindFailures(CONTENT[hexobjectKey], outcome.hexobjectKey, CONTENT).length
  )
    return 'the outcome cannot be the back of this token kind';
  const assigned = assignedOutcomeOf({ hexobjectKey, twoSided });
  if (activeFace === 'BACK' && !assigned) return 'a token without an outcome shows its front';
  const keepsState =
    assigned?.type === 'TOKEN' &&
    getPrototype(assigned.hexobjectKey).groupType === EHexobjectGroup.CONSTRUCTION;
  if (lifecycle && !(outcome && assigned?.type === 'TOKEN' && leadsToDelve(assigned.hexobjectKey)))
    return 'only an outcome that leads to a delve has a lifecycle';
  return back && !keepsState ? 'the back of this token keeps no state' : null;
}

function kindIssue(saved: SavedToken): string | null {
  const prototype = getPrototype(saved.hexobjectKey);
  if (prototype.groupType !== saved.groupType) return 'the group differs from the token kind';
  if (saved.token && saved.token.type !== saved.hexobjectKey)
    return 'the item token differs from the token kind';
  const sideIssue = twoSidedIssue(saved);
  if (sideIssue) return sideIssue;
  if (saved.groupType !== EHexobjectGroup.CREATURE || !saved.creature) return null;
  const isSquad = prototype.groupType === EHexobjectGroup.CREATURE && !!prototype.creature.squad;
  const hasSquadState = Object.keys(squadInstanceSchema.shape).some(
    (field) => field in saved.creature!,
  );
  return hasSquadState && !isSquad ? 'only a squad has squad state' : null;
}

export const savedTokenSchema = z
  .unknown()
  .superRefine((raw, ctx) => {
    for (const field of unknownTokenFields(raw))
      ctx.addIssue({ code: 'custom', message: `unknown token field: ${field}` });
  })
  .pipe(
    tokenRecordSchema.superRefine((saved, ctx) => {
      const message = kindIssue(saved);
      if (message) ctx.addIssue({ code: 'custom', message });
    }),
  );

export function savedTokenOf(token: THexobject): SavedToken {
  return savedTokenSchema.parse(token);
}
