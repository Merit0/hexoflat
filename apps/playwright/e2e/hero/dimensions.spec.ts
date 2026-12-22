import { test } from '@fixtures';
import { DimensionItemsFeature } from '@features/world/dimension-items.feature';

const GLOOM = /Gloom|Морок/;
const SPARK = /Spark|Іскра/;
const ALIEN = /Alien|Прибулець/;

test.describe.skip(
  'dimension ownership through the game @needs-tokens:tool',
  { tag: ['@hero'] },
  () => {
    for (const [tokenType, label] of [
      ['gloom', GLOOM],
      ['spark', SPARK],
    ] as const) {
      test(`${tokenType} equipment keeps its full token through gates and reload`, async () => {
        const items = new DimensionItemsFeature();
        await items.startWithBase(tokenType);
        await items.equipAndVerify(label);
        await items.travelToUnderworldAndReload(label);
      });
    }

    test('ALIEN equipment remains Nowhere-owned after cross-dimension travel', async () => {
      const items = new DimensionItemsFeature();
      await items.startWithAlien();
      await items.equipAndVerify(ALIEN);
      await items.travelToUnderworldAndReload(ALIEN);
    });

    test('GLOOM trading and buyback preserve the complete stored token', async () => {
      const items = new DimensionItemsFeature();
      await items.startWithBase('gloom');
      await items.sellBuybackAndReload(GLOOM);
    });

    test('ALIEN trading and buyback preserve authored properties and skills', async () => {
      const items = new DimensionItemsFeature();
      await items.startWithAlien();
      await items.sellBuybackAndReload(ALIEN);
    });
  },
);
