import { describe, expect, it } from 'vitest';
import { BATTLEFIELD_CRYPT_MODEL } from '../../content/boards/models/battlefield-crypt';
import { RecipeSchema, type BoardRecipeInput } from '../../content/boards/recipe-schema';
import { DELVE_PROFILES } from '../../content/delves';
import { delveLevelBoard } from '../../delves/delve-levels';
import fixtures from '../../delves/fixtures/delve-generation-v1.json';
import { sha256Hex } from '../../utils/hash/sha256';
import { withCellKeyIds } from '../token-ids-test-setup';
import { runBoardPipeline } from './run-board-pipeline';
import { testGame } from '../../world/game-boards-test-setup';

const SEEDS = 100;

function withoutRoster({ descriptor }: ReturnType<typeof runBoardPipeline>) {
  if (descriptor.kind !== 'RECIPE' || !descriptor.params) return descriptor;
  const params = { ...descriptor.params };
  delete params.delveRoster;
  return { ...descriptor, params };
}

function digest(
  recipe: BoardRecipeInput,
  params: Record<string, unknown>,
  pipelineVersion?: number,
): string {
  const prints: string[] = [];
  for (let index = 0; index < SEEDS; index += 1) {
    const built = runBoardPipeline(recipe, {
      boardId: recipe.id,
      seed: `gen-key-02:${index}`,
      params,
      pipelineVersion,
      game: testGame(),
    });
    prints.push(
      JSON.stringify({ map: withCellKeyIds(built.map.toJSON()), descriptor: withoutRoster(built) }),
    );
  }
  return sha256Hex(prints.join('\n'));
}

const COVERED_BATTLEFIELD = {
  ...BATTLEFIELD_CRYPT_MODEL,
  id: 'battlefield-covered',
  stages: {
    ...BATTLEFIELD_CRYPT_MODEL.stages,
    objects: [{ kind: 'battle-cover', cover: [2, 4], objects: ['stone-wall', 'rock'] }],
    checks: [
      {
        kind: 'tactical-budget',
        hazards: [1, 2],
        minLedges: 0,
        cover: [2, 4],
        minCombos: 0,
        blocking: ['stone-wall', 'rock'],
        hazard: 'saw',
      },
    ],
  },
} satisfies BoardRecipeInput;

describe('REQ-GEN-KEY-02: boards keep their output after token keys moved into board data', () => {
  it.skip('pinned pipeline 1 delve recipes give the recorded maps', () => {
    const digests = Object.fromEntries(
      DELVE_PROFILES.flatMap((profile) =>
        fixtures.map((fixture) => {
          const kind = fixture.recipe.id === 'cave-boss' ? 'boss' : 'cave';
          const params = { ...delveLevelBoard(profile, kind).params };
          delete params.delveRoster;
          const roster =
            'delveRoster' in fixture.params ? { delveRoster: fixture.params.delveRoster } : {};
          return [
            `${profile.id}/${kind}`,
            digest(RecipeSchema.parse(fixture.recipe), { ...params, ...roster }, 1),
          ];
        }),
      ),
    );
    expect(digests).toMatchInlineSnapshot(`
      {
        "silesia-cave-north/boss": "be38d451d42e9a8f7d6415a4922356f269e1bb51841fade217d0d3aa085b7a8b",
        "silesia-cave-north/cave": "884d3fcae979d7d732a0cab48e0fae9bbb67dc6c1850cc1d5e4b32f81696f71e",
        "silesia-cave-south/boss": "7e1a59c0a3348594e3a34478545e6d428c254334dcca1f48d2c50b7f800738f5",
        "silesia-cave-south/cave": "85665da391c301af247c8fae92a5e4e7f1be1a9ac66a578b65529c113ad35f2e",
        "silesia-cave-west/boss": "7b3da9da2ffb56c97525726e592ddb7b5bada4ff44e6066224a91528453d50d1",
        "silesia-cave-west/cave": "e7b2f67cb525b549497173a91982a47362808c66e1045f812cd6f4b553861de5",
      }
    `);
  });

  it.skip('battlefield and covered battlefield recipes give the recorded maps', () => {
    expect({
      battlefield: digest(BATTLEFIELD_CRYPT_MODEL, {}),
      covered: digest(COVERED_BATTLEFIELD, {}),
    }).toMatchInlineSnapshot(`
      {
        "battlefield": "1555422405fdee74b6ddd5c6103d5fe4863e922efbab556d989aab0ce77e8c7e",
        "covered": "a190f20c6538583b8af612c997400ff642cf0883b08618a3d00d0780b9455ac4",
      }
    `);
  });
});
