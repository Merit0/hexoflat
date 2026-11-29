import { describe, expect, it } from 'vitest';
import { CAVE_MODEL } from '@hexoflat/engine/content/boards/models/cave';
import { DELVE_ENTRY_MODEL } from '@hexoflat/engine/content/boards/models/delve-entry';
import { DELVE_CAVE_MODEL } from '@hexoflat/engine/content/boards/models/delve-cave';
import { CAVE_BOSS_MODEL } from '@hexoflat/engine/content/boards/models/cave-boss';
import { serializeBoardModel } from '@hexoflat/engine/boards/board-model-serializer';
import { handleBoardModelSaveRequest } from './board-model-save-handler';

describe('handleBoardModelSaveRequest', () => {
  it('accepts a valid model and returns the canonical file to write', () => {
    const result = handleBoardModelSaveRequest(JSON.stringify(CAVE_MODEL));

    expect(result.status).toBe(200);
    expect(result.body).toEqual({ ok: true });
    expect(result.fileName).toBe('cave.ts');
    expect(result.fileContent).toBe(serializeBoardModel(CAVE_MODEL));
  });

  it('rejects a body that is not JSON', () => {
    const result = handleBoardModelSaveRequest('nope');

    expect(result.status).toBe(400);
    expect(result.fileName).toBeUndefined();
  });

  it('rejects a model that fails the recipe schema', () => {
    const broken = { ...CAVE_MODEL, frame: { columns: 40, rows: 17 } };
    const result = handleBoardModelSaveRequest(JSON.stringify(broken));

    expect(result.status).toBe(400);
    expect(result.body.ok).toBe(false);
    expect(result.fileName).toBeUndefined();
  });

  it('rejects an unknown recipe stage before serializing it', () => {
    const stages = { ...CAVE_MODEL.stages, reliefs: [{ kind: 'lake' }] };
    const result = handleBoardModelSaveRequest(JSON.stringify({ ...CAVE_MODEL, stages }));

    expect(result.status).toBe(400);
    expect(result.body.reason).toContain('reliefs');
    expect(result.fileContent).toBeUndefined();
  });

  it.each([
    ['unknown kind', { kind: 'missing-piece' }, /no form piece "missing-piece"/],
    ['inherited name', { kind: 'constructor' }, /no form piece "constructor"/],
    ['invalid parameters', { kind: 'blobs', count: 'many' }, /form.*blobs.*count/s],
  ])('rejects FORM:blobs changes with %s before writing a file', (_label, piece, reason) => {
    const model = { ...CAVE_MODEL, stages: { ...CAVE_MODEL.stages, form: [piece] } };
    const result = handleBoardModelSaveRequest(JSON.stringify(model));

    expect(result.status).toBe(400);
    expect(result.body.reason).toMatch(reason);
    expect(result.fileName).toBeUndefined();
  });

  it.each([
    [
      DELVE_ENTRY_MODEL,
      {
        objects: [
          {
            kind: 'rules',
            rules: [
              {
                id: 'entry-quest',
                pick: 'delve-entry-quest',
                count: 1,
                where: { region: 'entry', freeAround: 3 },
                required: true,
              },
            ],
          },
        ],
      },
      /entry.*must start without an entry quest marker/,
    ],
    [DELVE_CAVE_MODEL, { gates: [{ kind: 'entry' }] }, /cave.*needs a visible delve-descent/],
    [CAVE_BOSS_MODEL, { objects: [] }, /boss.*must build the profile boss/],
  ] as const)('rejects changes that break the delve role of $0.id', (recipe, patch, reason) => {
    const edited = { ...recipe, stages: { ...recipe.stages, ...patch } };
    const result = handleBoardModelSaveRequest(JSON.stringify(edited));

    expect(result.status).toBe(400);
    expect(result.body.reason).toMatch(reason);
    expect(result.fileContent).toBeUndefined();
  });

  it('rejects an id that is not an existing model, including path traversal', () => {
    for (const id of ['../../etc/passwd', 'brand-new', '__proto__']) {
      const result = handleBoardModelSaveRequest(JSON.stringify({ ...CAVE_MODEL, id }));

      expect(result.status).toBe(400);
      expect(result.fileName).toBeUndefined();
    }
  });

  it('rejects a static recipe', () => {
    const result = handleBoardModelSaveRequest(JSON.stringify({ ...CAVE_MODEL, kind: 'static' }));

    expect(result.status).toBe(400);
    expect(result.body.reason).toContain('generated');
  });
});
