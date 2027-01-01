import { EHexobjectGroup } from '../../abstraction/hexobject-abstraction';
import { availableInDimension } from '../../dimensions/availability';
import { contentKey, isContentKey } from '../content-keys';
import { CONTENT, type TContentCatalogue } from '../content-map';
import { isSquadKey } from '../squad-keys';
import { STATIC_DRAWINGS, type LegendEntry, type StaticBoardDrawing } from '../boards';
import { parseBoardRows } from '../../boards/board-rows';
import { delveRecipeProblems } from './validate-delve-recipes';
import { DELVE_PROFILES, DelveProfileSchema, type DelveProfile } from '.';

function squadProblems(profile: DelveProfile, squad: string): string[] {
  if (!isSquadKey(squad)) return [`"${squad}" is not a squad`];
  const { dimension } = CONTENT[squad];
  if (dimension === profile.dimension || profile.allowForeign.includes(squad)) return [];
  return [`squad "${squad}" belongs to ${dimension}, not to ${profile.dimension}`];
}

function boundaryProblems({ boundary, dimension }: DelveProfile): string[] {
  if (!boundary) return [];
  const { hexobjectKey } = boundary;
  const kind = CONTENT[contentKey(hexobjectKey)];
  if (kind.groupType !== EHexobjectGroup.RESOURCE) return [`"${hexobjectKey}" is not a resource`];
  if (availableInDimension(kind, dimension)) return [];
  return [`boundary "${hexobjectKey}" belongs to ${kind.dimension}, not to ${dimension}`];
}

export function delveProfileProblems(raw: unknown): string[] {
  const parsed = DelveProfileSchema.safeParse(raw);
  if (!parsed.success) return [parsed.error.message];
  const profile = parsed.data;
  return [
    ...[...profile.squads.map(({ squad }) => squad), profile.boss.squad].flatMap((squad) =>
      squadProblems(profile, squad),
    ),
    ...profile.allowForeign
      .filter((squad: string) => !isSquadKey(squad))
      .map((squad) => `"${squad}" in allowForeign is not a squad`),
    ...boundaryProblems(profile),
    ...delveRecipeProblems(profile),
  ];
}

export function leadsToDelve(key: string, content: TContentCatalogue = CONTENT): boolean {
  if (!isContentKey(key)) return false;
  const enter = content[key]?.enter;
  return enter?.type === 'WORLD' && enter.transition?.to.source === 'DELVE';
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
