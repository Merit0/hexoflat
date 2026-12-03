import { describe, expect, it } from 'vitest';
import { upcastAggregate } from '../aggregates/registry';
import { progressStateSchema } from '../aggregates/progress-state';
import { inside } from '../world/delve-world-test-setup';
import { upcastSavedBoardParams } from './upcast-generation-keys';

type SavedPiece = Record<string, unknown> & { kind: string };
type SavedBoard = {
  recipe: { stages: Record<string, SavedPiece[]> };
  params: Record<string, unknown>;
};
type SavedProgress = {
  delves: {
    records: Record<
      string,
      {
        generation: {
          pipelineVersion: number;
          boards: Record<string, SavedBoard>;
          entryPuzzle: Record<string, unknown>;
        };
      }
    >;
  };
};

const IMPLIED: Record<string, { field: string; key: string }> = {
  wall: { field: 'hexobject', key: 'stone-wall' },
  descent: { field: 'hexobject', key: 'delve-descent' },
  'delve-treasure': { field: 'chest', key: 'chest' },
};

function dropImpliedKeys(pieces: SavedPiece[]): void {
  for (const piece of pieces) {
    const implied = IMPLIED[piece.kind];
    if (implied && piece[implied.field] === implied.key) delete piece[implied.field];
  }
}

function savedBeforeKeys() {
  const { progress } = inside().run;
  const saved = JSON.parse(JSON.stringify(progress)) as SavedProgress;
  for (const { generation } of Object.values(saved.delves.records)) {
    delete generation.entryPuzzle.failureEnemy;
    for (const board of Object.values(generation.boards))
      Object.values(board.recipe.stages).forEach(dropImpliedKeys);
  }
  return { progress, saved };
}

describe('a saved delve generation keeps its boards after token keys moved into board data', () => {
  it('progress 16 gets the keys the old code implied and parses as the current state', () => {
    const { progress, saved } = savedBeforeKeys();
    expect(JSON.stringify(saved)).not.toMatch(
      /"hexobject":"stone-wall"|"chest":"chest"|failureEnemy/,
    );
    const upcast = upcastAggregate('progress', 16, saved, { heroId: progress.knowledge.heroId });
    expect(progressStateSchema.parse(upcast)).toEqual(progress);
  });

  it('a progress 16 entry puzzle without the failure enemy no longer parses without the upcaster', () => {
    const { saved } = savedBeforeKeys();
    expect(progressStateSchema.safeParse(saved).success).toBe(false);
  });

  it('REQ-DELVE-006 a pipeline 1 generation gets the roster its delve treasure always placed', () => {
    const { saved } = savedBeforeKeys();
    const record = Object.values(saved.delves.records)[0];
    record.generation.pipelineVersion = 1;
    const cave = record.generation.boards.cave;
    cave.params.delveRoster = {
      spacing: 9,
      place: [{ squad: 'archer-watch', spot: 'deep', minSteps: 1 }],
    };
    const upcast = upcastAggregate('progress', 16, saved, { heroId: 'hero' }) as SavedProgress;
    const roster = Object.values(upcast.delves.records)[0].generation.boards.cave.params
      .delveRoster;
    expect(roster).toEqual({
      spacing: 3,
      place: [
        { squad: 'skeleton-pack', spot: 'deep', minSteps: 3, guardsChest: true },
        { squad: 'lone-skeleton', spot: 'dead-end', minSteps: 3 },
      ],
    });
  });

  it('a later pipeline keeps a saved roster and gives a missing one the implied roster', () => {
    const recipe = { stages: { objects: [{ kind: 'delve-treasure' }] } };
    const roster = { spacing: 2, place: [] };
    expect(upcastSavedBoardParams(recipe, { delveRoster: roster }, 2).delveRoster).toBe(roster);
    expect(upcastSavedBoardParams(recipe, {}, 2).delveRoster).toMatchObject({ spacing: 3 });
    expect(upcastSavedBoardParams({ stages: { objects: [] } }, {}, 1)).toEqual({});
  });
});
