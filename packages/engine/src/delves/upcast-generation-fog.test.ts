import { describe, expect, it } from 'vitest';
import { upcastAggregate } from '../aggregates/registry';
import { progressStateSchema } from '../aggregates/progress-state';
import { inside } from '../world/delve-world-test-setup';

const LEGACY_FOG = { SIGHT: 'FOG', NONE: 'ALL_REVEALED' } as const;

function savedWithLegacyFog() {
  const { progress } = inside().run;
  const saved = JSON.parse(JSON.stringify(progress)) as {
    delves: {
      records: Record<
        string,
        { generation: { boards: Record<string, { recipe: { fog: string } }> } }
      >;
    };
  };
  for (const record of Object.values(saved.delves.records))
    for (const board of Object.values(record.generation.boards))
      board.recipe.fog = LEGACY_FOG[board.recipe.fog as keyof typeof LEGACY_FOG];
  return { progress, saved };
}

describe('a saved delve generation keeps its fog after the fog vocabulary change', () => {
  it('progress 15 reads the old FOG recipe value as SIGHT', () => {
    const { progress, saved } = savedWithLegacyFog();
    expect(JSON.stringify(saved)).toContain('"fog":"FOG"');
    const upcast = upcastAggregate('progress', 15, saved, { heroId: progress.knowledge.heroId });
    expect(progressStateSchema.parse(upcast)).toEqual(progress);
  });

  it('the old FOG value no longer parses without the upcaster', () => {
    const { saved } = savedWithLegacyFog();
    expect(progressStateSchema.safeParse(saved).success).toBe(false);
  });
});
