import { HEXOBJECT_KEYS, type THexobjectKey } from '../../registry/hexobjects-registry';
import { ALL_QUESTS } from '../../quests/all-quests';
import { CONTENT } from '../content-map';
import { isSquadKey } from '../squad-keys';
import { STATIC_DRAWINGS, type LegendEntry, type StaticBoardDrawing } from '../boards';
import { BOARD_MODELS } from '../boards/models';
import { parseBoardRows } from '../../boards/board-rows';
import { DELVE_ENTRY_QUESTS } from './entry-quest.content';
import { DELVE_LOCATION, DELVE_PROFILES, DelveProfileSchema, type DelveProfile } from '.';

function squadProblems(profile: DelveProfile, squad: string): string[] {
  if (!isSquadKey(squad)) return [`"${squad}" is not a squad`];
  const { dimension } = CONTENT[squad];
  if (dimension === profile.dimension || profile.allowForeign.includes(squad)) return [];
  return [`squad "${squad}" belongs to ${dimension}, not to ${profile.dimension}`];
}

function recipeProblems(profile: DelveProfile): string[] {
  const recipe = BOARD_MODELS[profile.caveRecipe];
  if (!recipe) return [`unknown recipe "${profile.caveRecipe}"`];
  if (recipe.dimension === profile.dimension) return [];
  return [`recipe "${recipe.id}" belongs to ${recipe.dimension}, not to ${profile.dimension}`];
}

export function delveProfileProblems(raw: unknown): string[] {
  const parsed = DelveProfileSchema.safeParse(raw);
  if (!parsed.success) return [parsed.error.message];
  const profile = parsed.data;
  return [
    ...[...profile.squads, profile.boss.squad].flatMap((squad) => squadProblems(profile, squad)),
    ...profile.allowForeign
      .filter((squad: string) => !isSquadKey(squad))
      .map((squad) => `"${squad}" in allowForeign is not a squad`),
    ...recipeProblems(profile),
    ...profile.entryQuests
      .filter(
        (id) =>
          !Object.hasOwn(DELVE_ENTRY_QUESTS, id) || ALL_QUESTS[id]?.objective.kind !== 'expedition',
      )
      .map((id) => `unknown quest "${id}"`),
  ];
}

export function leadsToDelve(key: THexobjectKey): boolean {
  if (key === HEXOBJECT_KEYS.DELVE_DESCENT) return false;
  const { enter } = CONTENT[key];
  return enter?.type === 'WORLD' && enter.locationKey === DELVE_LOCATION;
}

function entranceProblem(entry: LegendEntry, knownIds: ReadonlySet<string>): string | null {
  const id = entry.overrides?.delveProfileId;
  if (!leadsToDelve(entry.hexobjectKey))
    return id === undefined ? null : `"${entry.hexobjectKey}" is not a delve entrance`;
  if (typeof id !== 'string') return `"${entry.hexobjectKey}" has no delveProfileId`;
  return knownIds.has(id) ? null : `unknown delve profile "${id}"`;
}

export function delveEntranceProblems(
  drawing: StaticBoardDrawing,
  profiles: readonly DelveProfile[] = DELVE_PROFILES,
): string[] {
  const knownIds = new Set(profiles.map(({ id }) => id));
  const drawn = new Set(parseBoardRows(drawing.rows).flat());
  return Object.entries(drawing.legend)
    .filter(([symbol]) => drawn.has(symbol))
    .map(([, entry]) => entranceProblem(entry, knownIds))
    .filter((problem): problem is string => problem !== null);
}

export function delveContentFailures(
  profiles: readonly DelveProfile[] = DELVE_PROFILES,
  drawings: readonly StaticBoardDrawing[] = STATIC_DRAWINGS,
): string[] {
  const ids = profiles.map(({ id }) => id);
  return [
    ...ids
      .filter((id, index) => ids.indexOf(id) !== index)
      .map((id) => `[delve ${id}] listed twice`),
    ...profiles.flatMap((profile) =>
      delveProfileProblems(profile).map((problem) => `[delve ${profile.id}] ${problem}`),
    ),
    ...drawings.flatMap((drawing) =>
      delveEntranceProblems(drawing, profiles).map(
        (problem) => `[drawing ${drawing.id}] ${problem}`,
      ),
    ),
  ];
}
