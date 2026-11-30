import { z } from 'zod';
import type { DomainEvent } from '../commands/types';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import { BOARD_MODELS } from '../content/boards/models';
import type { DelveProfile } from '../content/delves';
import { MAP_TIERS, type TMapTier } from '../tokens/token-keys';
import { assertNever } from '../utils/assert-never';
import { sha256Hex } from '../utils/hash/sha256';
import { deriveStream } from '../utils/random-seeded';

const count = z.number().int().nonnegative();

export const DELVE_LEVEL_KINDS = ['entry', 'cave', 'boss'] as const;
export type DelveLevelKind = (typeof DELVE_LEVEL_KINDS)[number];

export const delveLevelSchema = z.strictObject({
  index: count,
  kind: z.enum(DELVE_LEVEL_KINDS),
  mapId: z.string().min(1).max(80).optional(),
  recipeVersion: count.optional(),
});
export type DelveLevel = z.infer<typeof delveLevelSchema>;
export type BuiltDelveLevel = Required<DelveLevel>;

export function isBuilt(level: DelveLevel): level is BuiltDelveLevel {
  return level.mapId !== undefined;
}

export function delveLevelSeed(seed: string, index: number): string {
  return deriveStream(seed, `level:${index}`).state.seed;
}

export function delveMapId(
  heroId: string,
  entranceId: string,
  openCounter: number,
  index: number,
): string {
  const hex = sha256Hex(`delve-map:${heroId}:${entranceId}:${openCounter}:${index}`);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

export function planDelveLevels(
  { caveLevels: [min, max] }: Pick<DelveProfile, 'caveLevels'>,
  seed: string,
): DelveLevel[] {
  const caves = min + Math.floor(deriveStream(seed, 'cave-levels')() * (max - min + 1));
  const kinds: DelveLevelKind[] = ['entry', ...Array<'cave'>(caves).fill('cave'), 'boss'];
  return kinds.map((kind, index) => ({ index, kind }));
}

export interface DelveLevelBoard {
  recipe: BoardRecipeInput;
  params: Record<string, unknown>;
}

function bossTier(tier: TMapTier): TMapTier {
  return MAP_TIERS.find((candidate) => candidate === tier + 1) ?? tier;
}

export function delveLevelRecipeId(
  {
    entryRecipe,
    caveRecipe,
    bossRecipe,
  }: Pick<DelveProfile, 'entryRecipe' | 'caveRecipe' | 'bossRecipe'>,
  kind: DelveLevelKind,
): string {
  return { entry: entryRecipe, cave: caveRecipe, boss: bossRecipe }[kind];
}

function delveRoster(profile: DelveProfile, kind: 'cave' | 'boss') {
  return {
    spacing: profile.squadSpacing,
    place: profile.squads.map(({ bossSpot, ...placement }) => ({
      ...placement,
      spot: kind === 'boss' ? (bossSpot ?? placement.spot) : placement.spot,
    })),
  };
}

export function delveLevelBoard(
  profile: DelveProfile,
  kind: DelveLevelKind,
  models: Readonly<Record<string, BoardRecipeInput>> = BOARD_MODELS,
): DelveLevelBoard {
  const { tier } = profile;
  const recipe = models[delveLevelRecipeId(profile, kind)];
  switch (kind) {
    case 'entry':
      return { recipe, params: { tier } };
    case 'cave':
      return {
        recipe,
        params: {
          tier,
          chestChance: profile.chestChance,
          guardedChestChance: profile.guardedChestChance,
          delveRoster: delveRoster(profile, kind),
        },
      };
    case 'boss':
      return {
        recipe,
        params: {
          tier,
          boss: profile.boss.squad,
          bossTier: bossTier(tier),
          delveRoster: delveRoster(profile, kind),
        },
      };
    default:
      return assertNever(kind);
  }
}

interface LevelOwner {
  entranceId: string;
  levels: DelveLevel[];
}

export function buildDelveLevel<T extends LevelOwner>(
  record: T,
  input: { heroId: string; openCounter: number; index: number },
): { record: T; events: DomainEvent[] } {
  const { heroId, openCounter, index } = input;
  const { entranceId } = record;
  const planned = record.levels.find((level) => level.index === index);
  if (!planned) throw new Error(`Delve ${entranceId} has no level ${index}`);
  const { recipeVersion } = planned;
  if (recipeVersion === undefined)
    throw new Error(`Delve ${entranceId} level ${index} has no pinned recipe version`);
  const built: BuiltDelveLevel = {
    ...planned,
    mapId: delveMapId(heroId, entranceId, openCounter, index),
    recipeVersion,
  };
  return {
    record: {
      ...record,
      levels: record.levels.map((level) => (level.index === index ? built : level)),
    },
    events: [
      {
        type: 'DELVE_LEVEL_BUILT',
        payload: { heroId, entranceId, index, kind: built.kind, mapId: built.mapId },
      },
    ],
  };
}
