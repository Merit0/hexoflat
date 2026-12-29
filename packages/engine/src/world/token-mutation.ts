import type { THexobject, THexobjectPrototype } from '../abstraction/hexobject-abstraction';
import { getPrototype } from '../content/content-accessors';
import {
  groupFieldsOf,
  ownsItsLock,
  savedTokenSchema,
  TOKEN_STATE,
  type TokenStateDelta,
} from './token-state';

type Fields = Record<string, unknown>;

export class TokenStateRefusedError extends Error {
  override readonly name = 'TokenStateRefusedError';
  readonly code = 'TOKEN_STATE_REFUSED';

  constructor(
    readonly tokenId: string,
    readonly reasons: readonly string[],
  ) {
    super(`TOKEN_STATE_REFUSED: token ${tokenId} cannot take this state: ${reasons.join(', ')}`);
  }
}

function fieldsOf(value: unknown): Fields {
  return typeof value === 'object' && value !== null ? (value as Fields) : {};
}

function changedKeys(before: Fields, after: Fields): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]))
    .sort();
}

export function changedFields(live: THexobject, next: THexobject): string[] {
  return changedKeys(fieldsOf(live), fieldsOf(next));
}

interface StateLevel {
  readonly path: string;
  readonly state: object;
  readonly live: Fields;
  readonly next: Fields;
  readonly content: Fields;
  readonly changed: readonly string[];
}

function levelsOf(live: THexobject, next: THexobject, content: THexobjectPrototype) {
  const { groupType } = live;
  const groupFields = groupFieldsOf(groupType);
  const level = (path: string, state: object, read: (token: object) => Fields): StateLevel => {
    const [before, after] = [read(live), read(next)];
    const changed = changedKeys(before, after);
    return { path, state, live: before, next: after, content: read(content), changed };
  };
  const ownGroup = groupFields ? { [groupType]: groupFields } : {};
  const own = level('', { ...TOKEN_STATE, ...ownGroup }, fieldsOf);
  const group = level(`${groupType}.`, groupFields ?? {}, (token) =>
    fieldsOf(fieldsOf(token)[groupType]),
  );
  return { own, group };
}

function returnsToContent(
  { content, next }: StateLevel,
  prototype: THexobjectPrototype,
  field: string,
): boolean {
  if (next[field] === undefined) return content[field] !== undefined;
  const isContentLock = field === 'isLocked' && !ownsItsLock(prototype);
  return isContentLock && next[field] !== content[field];
}

function refusedFields(level: StateLevel, prototype: THexobjectPrototype): string[] {
  return level.changed
    .filter(
      (field) => !Object.hasOwn(level.state, field) || returnsToContent(level, prototype, field),
    )
    .map((field) => `${level.path}${field}`);
}

function withChanges({ live, changed }: StateLevel, checked: Fields): Fields {
  const written = Object.fromEntries(changed.map((field) => [field, checked[field]]));
  return Object.fromEntries(
    Object.entries({ ...live, ...written }).filter(
      ([field, value]) => value !== undefined || !changed.includes(field),
    ),
  );
}

function replacesOutcome({ twoSided: live }: THexobject, { twoSided: next }: THexobject): boolean {
  return !!live?.outcome && JSON.stringify(live.outcome) !== JSON.stringify(next?.outcome);
}

type CheckedTokenState =
  | { readonly kind: 'ACCEPTED'; readonly state: THexobject }
  | { readonly kind: 'REFUSED'; readonly reasons: readonly string[] };

function checkedTokenState(live: THexobject, next: THexobject): CheckedTokenState {
  const { groupType } = live;
  const prototype = getPrototype(live.hexobjectKey);
  const { own, group } = levelsOf(live, next, prototype);
  const refused = [own, group].flatMap((level) => refusedFields(level, prototype));
  if (replacesOutcome(live, next)) refused.push('twoSided.outcome');
  if (refused.length) return { kind: 'REFUSED', reasons: refused };

  const checked = savedTokenSchema.safeParse(next);
  if (!checked.success) {
    const reasons = checked.error.issues.map(({ path, message }) => path.join('.') || message);
    return { kind: 'REFUSED', reasons };
  }

  const state = fieldsOf(checked.data);
  const accepted = withChanges(own, state);
  if (group.changed.length) accepted[groupType] = withChanges(group, fieldsOf(state[groupType]));
  return { kind: 'ACCEPTED', state: accepted as unknown as THexobject };
}

export function acceptedTokenState(live: THexobject, next: THexobject): THexobject {
  const checked = checkedTokenState(live, next);
  if (checked.kind === 'REFUSED') throw new TokenStateRefusedError(live.id, checked.reasons);
  return checked.state;
}

export function initialTokenState(token: THexobject): CheckedTokenState {
  const content = structuredClone(getPrototype(token.hexobjectKey));
  return checkedTokenState({ ...content, id: token.id }, token);
}

function pick(fields: Fields, names: readonly string[]): Fields {
  return Object.fromEntries(names.map((name) => [name, fields[name]]));
}

export function tokenStateDelta(from: THexobject, to: THexobject): TokenStateDelta | null {
  const { own, group } = levelsOf(from, to, getPrototype(from.hexobjectKey));
  if (!own.changed.length) return null;
  const { groupType } = from;
  const cleared = group.changed.filter((field) => group.next[field] === undefined);
  const written = group.changed.filter((field) => !cleared.includes(field));
  const state = {
    ...pick(
      own.next,
      own.changed.filter((field) => field !== String(groupType)),
    ),
    ...(written.length ? { [groupType]: pick(group.next, written) } : {}),
  };
  return {
    ...(Object.keys(state).length ? { state } : {}),
    ...(cleared.length ? { cleared } : {}),
  };
}

export function withTokenStateDelta(
  from: THexobject,
  { state = {}, cleared = [] }: TokenStateDelta,
): THexobject {
  const { groupType } = from;
  if (!groupFieldsOf(groupType)) return acceptedTokenState(from, { ...from, ...state });
  const group = { ...fieldsOf(fieldsOf(from)[groupType]), ...fieldsOf(state[groupType]) };
  for (const field of cleared) delete group[field];
  const next = { ...from, ...state, [groupType]: group };
  return acceptedTokenState(from, next);
}
