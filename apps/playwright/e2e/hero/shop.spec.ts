import { test } from '@fixtures';
import { OpenCampingMapFeature } from '@features/world/open-camping-map.feature';
import { OpenShopFeature } from '@features/world/open-shop.feature';
import { ShopBoardFeature } from '@features/world/shop-board.feature';
import { VerifyActionAlertFeature } from '@features/world/verify-action-alert.feature';
import { VerifyToolActionFeature } from '@features/world/verify-tool-action.feature';
import {
  HexobjectKeys as K,
  REFRESH_BASE_WILL,
  StackCoinPrices as Price,
  StackSellValues,
} from '@config/test-data';

const NONE = null;
const emptyGoods = (...first: { key: string; amount: number; sold?: boolean }[]) => [
  ...first,
  ...Array.from({ length: 8 - first.length }, () => NONE),
];
const NOT_ENOUGH_COINS = /not enough coins|не вистачає монет/i;
const NOT_ENOUGH_WILL = /not enough will|волі замало/i;
const TOO_HEAVY = /cannot carry that much weight|не витримає такої ваги/i;
const NOT_INTERESTED = /not interested|не цікавить/i;
const SWORD_SOLD_FOR = 200;
const AXE_SOLD_FOR = 24;

async function openStall() {
  await new OpenCampingMapFeature().open();
  const stall = new OpenShopFeature();
  await stall.open();
  return { stall, shop: new ShopBoardFeature() };
}

test.describe.skip('trader stall @needs-tokens:tool', { tag: ['@hero'] }, () => {
  test.describe('opening and closing', () => {
    test('Verify OPEN by hand on the stall opens the board with the trader and goods the server stocked', async () => {
      const { stall, shop } = await openStall();

      await stall.verifyIsOpen();
      await shop.verifyBanner();
      await shop.verifyServedGoods();
    });

    test('Verify every goods cell shows the whole-stack price: the content price of a stack, the token price of gear', async () => {
      const { shop } = await openStall();

      await shop.givenGoods([
        { key: K.healthBottle, amount: 3 },
        { key: K.axe, amount: 1 },
        { key: K.sword, amount: 1 },
      ]);
      const axePrice = await shop.goodsTokenPrice(1);
      const swordPrice = await shop.goodsTokenPrice(2);

      await shop.verifyGoodsCell(0, {
        key: K.healthBottle,
        amount: 3,
        price: 3 * Price.healthBottle,
      });
      await shop.verifyGoodsCell(1, { key: K.axe, amount: 1, price: axePrice });
      await shop.verifyGoodsCell(2, { key: K.sword, amount: 1, price: swordPrice });
      await shop.verifyGoodsCell(3, NONE);
    });

    test('Verify both tab texts are bold, whichever tab is active', async () => {
      const { shop } = await openStall();

      await shop.verifyTabTextIsBold();
      await shop.openBuybackTab();
      await shop.verifyTabTextIsBold();
    });

    test('Verify Refresh works only on the Goods tab and is disabled on Buyback and Trade', async () => {
      const { shop } = await openStall();
      await shop.verifyRefreshEnabled(true);

      await shop.openBuybackTab();
      await shop.verifyRefreshEnabled(false);
      await shop.openTradeTab();
      await shop.verifyRefreshEnabled(false);
    });

    test('Verify the cross closes the board', async () => {
      const { stall } = await openStall();

      await stall.close();

      await stall.verifyIsClosed();
    });

    test('Verify Escape closes the board', async () => {
      const { stall } = await openStall();

      await stall.pressEscape();

      await stall.verifyIsClosed();
    });

    test('Verify walking away from the stall closes the board', async () => {
      const { stall } = await openStall();

      await stall.walkAwayFromTheStall();

      await stall.verifyIsClosed();
    });

    test('Verify closing the board stops the working hand tool', async () => {
      const { stall } = await openStall();

      await stall.close();

      await stall.verifyIsClosed();
      await new VerifyToolActionFeature().verifyToolHexHidden();
    });

    test('Verify Escape during a drag cancels only the drag: the board stays open and nothing is bought', async () => {
      const { stall, shop } = await openStall();
      await shop.givenGoods([{ key: K.axe, amount: 1 }]);
      await shop.givenBag([{ key: K.coins, amount: 100 }]);

      await shop.holdGoodsOverTheBag(0);
      await shop.pressEscape();
      await shop.releasePointer();

      await stall.verifyIsOpen();
      await shop.verifyNoDragGhost();
      await shop.verifyWalletCoins(100);
      await shop.verifyBagAmount(K.axe, 0);
      await shop.verifyTraderGoods(emptyGoods({ key: K.axe, amount: 1 }));
    });
  });

  test.describe('discounted goods', () => {
    const AXE_PRICE = 60;
    const HALF = AXE_PRICE / 2;

    test('Verify an exact own price buys the discounted good and the toast reports the saving', async () => {
      const { shop } = await openStall();
      await shop.givenDiscountedToken(K.axe, AXE_PRICE, 50);
      await shop.givenBag([{ key: K.coins, amount: 100 }]);
      await shop.verifyOfferBadge(0, 50);

      await shop.selectGoods(0);
      await shop.enterOwnPrice(String(HALF));
      await shop.pressBuy();

      await shop.verifyWalletCoins(100 - HALF);
      await shop.verifyBagAmount(K.axe, 1);
      await shop.verifyToastText(new RegExp(`${HALF}.*${HALF}`));
    });

    test('Verify a wrong own price wastes the good: coins stay whole and the cell reads Wasted, not Sold out', async () => {
      const { shop } = await openStall();
      await shop.givenDiscountedToken(K.axe, AXE_PRICE, 50);
      await shop.givenBag([{ key: K.coins, amount: 100 }]);

      await shop.selectGoods(0);
      await shop.enterOwnPrice('25');
      await shop.pressBuy();

      await shop.verifyWalletCoins(100);
      await shop.verifyBagAmount(K.axe, 0);
      await shop.verifyOfferWasted(0);
      await shop.selectGoods(0);
      await shop.verifyNoSelection();
    });

    test('Verify Buy waits for a number and neither the card nor the cell ever shows the discounted price', async () => {
      const { shop } = await openStall();
      await shop.givenDiscountedToken(K.axe, AXE_PRICE, 50);
      await shop.givenBag([{ key: K.coins, amount: 10 }]);

      await shop.selectGoods(0);
      await shop.verifyPriceInputShown(true);
      await shop.verifyBuyDisabled(true);
      await shop.verifyCardHidesPrice(HALF);
      await shop.enterOwnPrice(String(HALF));
      await shop.verifyBuyDisabled(false);
      await shop.pressBuy();

      await shop.verifyToastText(/short of coins|не вистачає монет/i);
      await shop.verifyWalletCoins(10);
      await shop.verifyOfferBadge(0, 50);
    });
  });

  test.describe('own trade slots', () => {
    const SLOTS_TAKEN = /slots are taken|слоти обміну зайняті/i;
    const eightAxes = Array.from({ length: 8 }, () => ({
      key: K.axe,
      amount: 1,
      unitPrice: 30,
    }));

    test('Verify List waits for a price, then lifts the item out of the bag into the first slot and counts it on the tab', async () => {
      const { shop } = await openStall();
      await shop.givenBag([{ key: K.axe, amount: 1 }]);
      await shop.openTradeTab();
      await shop.verifyOwnSlot(0, null);

      await shop.selectBagItem(K.axe);
      await shop.verifyBuyDisabled(true);
      await shop.enterOwnPrice('30');
      await shop.verifyBuyDisabled(false);
      await shop.pressBuy();

      await shop.verifyBagAmount(K.axe, 0);
      await shop.verifyOwnSlot(0, { key: K.axe, amount: 1, price: 30 });
      await shop.verifyTradeCount(1);
      await shop.verifyListingsOnServer([
        { key: K.axe, amount: 1, unitPrice: 30 },
        null,
        null,
        null,
        null,
        null,
        null,
        null,
      ]);
      await shop.verifyToastText(/30/);
    });

    test('Verify a stack is listed whole at the price per unit', async () => {
      const { shop } = await openStall();
      await shop.givenBag([{ key: K.healthBottle, amount: 3 }]);
      await shop.openTradeTab();

      await shop.selectBagItem(K.healthBottle);
      await shop.pickMaxQuantity();
      await shop.enterOwnPrice('14');
      await shop.pressBuy();

      await shop.verifyOwnSlot(0, { key: K.healthBottle, amount: 3, price: 14 });
      await shop.verifyBagAmount(K.healthBottle, 0);
    });

    test('Verify a listed slot can be repriced and then taken back into the bag', async () => {
      const { shop } = await openStall();
      await shop.givenBag([{ key: K.axe, amount: 1 }]);
      await shop.openTradeTab();
      await shop.selectBagItem(K.axe);
      await shop.enterOwnPrice('30');
      await shop.pressBuy();

      await shop.selectOwnSlot(0);
      await shop.enterOwnPrice('35');
      await shop.pressSetPrice();
      await shop.verifyOwnSlot(0, { key: K.axe, amount: 1, price: 35 });

      await shop.selectOwnSlot(0);
      await shop.pressBuy();

      await shop.verifyOwnSlot(0, null);
      await shop.verifyBagAmount(K.axe, 1);
      await shop.verifyTradeCount(0);
    });

    test('Verify with all eight slots taken List is disabled with a reason', async () => {
      const { shop } = await openStall();
      await shop.givenTrader({ listings: eightAxes });
      await shop.givenBag([{ key: K.sword, amount: 1 }]);
      await shop.openTradeTab();
      await shop.verifyTradeCount(8);

      await shop.selectBagItem(K.sword);
      await shop.enterOwnPrice('300');

      await shop.verifyBuyDisabled(true);
      await shop.verifyCardReason(SLOTS_TAKEN);
    });

    test('Verify paid new goods leave the own slots untouched', async () => {
      const { shop } = await openStall();
      await shop.givenTrader({ listings: [eightAxes[0], ...eightAxes.slice(1).map(() => null)] });
      await shop.givenWill(REFRESH_BASE_WILL);

      await shop.pressNewGoods();

      await shop.verifyOwnSlot(0, { key: K.axe, amount: 1, price: 30 });
      await shop.verifyTradeCount(1);
    });

    test('Verify a listed item survives a reload', async () => {
      const { stall, shop } = await openStall();
      await shop.givenBag([{ key: K.axe, amount: 1 }]);
      await shop.openTradeTab();
      await shop.selectBagItem(K.axe);
      await shop.enterOwnPrice('30');
      await shop.pressBuy();
      await shop.verifyOwnSlot(0, { key: K.axe, amount: 1, price: 30 });

      await stall.openAfterReload();

      await shop.verifyListingsOnServer([
        { key: K.axe, amount: 1, unitPrice: 30 },
        null,
        null,
        null,
        null,
        null,
        null,
        null,
      ]);
    });
  });

  test.describe('buying', () => {
    test('Verify dragging goods onto a bag cell buys them: the price is paid, the item lands in the bag, the cell stays as sold out on the server', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.axe, amount: 1 }]);
      const price = await shop.goodsTokenPrice(0);
      await shop.givenBag([{ key: K.coins, amount: price + 100 }]);

      await shop.buyByDraggingToABagCell(0);

      await shop.verifyBagAmount(K.axe, 1);
      await shop.verifyWalletCoins(100);
      await shop.verifyTraderGoods(emptyGoods({ key: K.axe, amount: 1, sold: true }));
      await shop.verifyGoodsCellSoldOut(0, K.axe);
      await shop.verifyCoinsOnBanner(100);
    });

    test('Verify a bought-out good stays on the shelf at 30% with a Sold out label and no price, and cannot be bought again', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.axe, amount: 1 }]);
      const price = await shop.goodsTokenPrice(0);
      await shop.givenBag([{ key: K.coins, amount: 2 * price }]);
      await shop.buyByDraggingToABagCell(0);
      await shop.verifyWalletCoins(price);

      await shop.verifyGoodsCellSoldOut(0, K.axe);
      await shop.selectGoods(0);
      await shop.verifyNoSelection();
      await shop.buyByDoubleClick(0);

      await shop.verifyWalletCoins(price);
      await shop.verifyBagAmount(K.axe, 1);
    });

    test('Verify half of a stack bought with Shift does not mark the good sold out', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.healthBottle, amount: 5 }]);
      await shop.givenBag([{ key: K.coins, amount: 100 }]);

      await shop.buyHalfByDraggingToABagCell(0);

      await shop.verifyGoodsCell(0, {
        key: K.healthBottle,
        amount: 3,
        price: 3 * Price.healthBottle,
      });
    });

    test('Verify having exactly the price is enough: the shield is bought and the purse is empty', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.shield, amount: 1 }]);
      const price = await shop.goodsTokenPrice(0);
      await shop.givenBag([{ key: K.coins, amount: price }]);

      await shop.buyByDraggingToABagCell(0);

      await shop.verifyBagAmount(K.shield, 1);
      await shop.verifyWalletCoins(0);
    });

    test('Verify one coin short is refused: nothing is bought or paid, and the message names the price', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.shield, amount: 1 }]);
      const price = await shop.goodsTokenPrice(0);
      await shop.givenBag([{ key: K.coins, amount: price - 1 }]);
      await shop.verifyGoodsPriceAffordable(0, false);

      await shop.buyByDraggingToABagCell(0);

      await new VerifyActionAlertFeature().verifyIsShownMatching(NOT_ENOUGH_COINS);
      await new VerifyActionAlertFeature().verifyIsShownMatching(new RegExp(`\\b${price}\\b`));
      await shop.verifyWalletCoins(price - 1);
      await shop.verifyBagAmount(K.shield, 0);
      await shop.verifyTraderGoods(emptyGoods({ key: K.shield, amount: 1 }));
    });

    test('Verify the drag label warns that the goods cannot be afforded before the pointer is released', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.sword, amount: 1 }]);
      const price = await shop.goodsTokenPrice(0);
      await shop.givenBag([{ key: K.coins, amount: price - 1 }]);

      await shop.holdGoodsOverTheBag(0);

      await shop.verifyDragLabel('cantAfford');
      await shop.pressEscape();
      await shop.releasePointer();
    });

    test('Verify dropping goods on the bag panel tops up the existing stack instead of starting a new one', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.healthBottle, amount: 3 }]);
      await shop.givenBag([
        { key: K.healthBottle, amount: 4 },
        { key: K.coins, amount: 100 },
      ]);

      await shop.buyByDroppingOnTheBag(0);

      await shop.verifyBagStacks(K.healthBottle, [7]);
      await shop.verifyWalletCoins(100 - 3 * Price.healthBottle);
    });

    test('Verify a Shift-drag buys half of an odd stack and leaves the rest on the shelf', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.healthBottle, amount: 5 }]);
      await shop.givenBag([{ key: K.coins, amount: 100 }]);

      await shop.buyHalfByDraggingToABagCell(0);

      await shop.verifyBagAmount(K.healthBottle, 2);
      await shop.verifyWalletCoins(100 - 2 * Price.healthBottle);
      await shop.verifyTraderGoods(emptyGoods({ key: K.healthBottle, amount: 3 }));
    });

    test('Verify a double click buys the whole stack', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.healthBottle, amount: 3 }]);
      await shop.givenBag([{ key: K.coins, amount: 100 }]);

      await shop.buyByDoubleClick(0);

      await shop.verifyBagAmount(K.healthBottle, 3);
      await shop.verifyWalletCoins(100 - 3 * Price.healthBottle);
    });

    test('Verify Enter on a focused goods cell buys it from the keyboard', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.axe, amount: 1 }]);
      const price = await shop.goodsTokenPrice(0);
      await shop.givenBag([{ key: K.coins, amount: price + 100 }]);

      await shop.buyByEnter(0);

      await shop.verifyBagAmount(K.axe, 1);
      await shop.verifyWalletCoins(100);
    });

    test('Verify goods too heavy for the bag are refused and nothing changes', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.shield, amount: 1 }]);
      const price = await shop.goodsTokenPrice(0);
      await shop.givenBag([
        { key: K.sword, amount: 1 },
        { key: K.shield, amount: 1 },
        { key: K.axe, amount: 1 },
        { key: K.pickaxe, amount: 1 },
        { key: K.returnScroll, amount: 50 },
        { key: K.coins, amount: price },
      ]);

      await shop.buyByDraggingToABagCell(0);

      await new VerifyActionAlertFeature().verifyIsShownMatching(TOO_HEAVY);
      await shop.verifyBagAmount(K.shield, 1);
      await shop.verifyWalletCoins(price);
      await shop.verifyTraderGoods(emptyGoods({ key: K.shield, amount: 1 }));
    });
  });

  test.describe('selecting a good and pressing Buy', () => {
    test('Verify clicking a good highlights it and shows its name, stack and stack price on a card, buying nothing yet', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([
        { key: K.healthBottle, amount: 3 },
        { key: K.axe, amount: 1 },
      ]);
      await shop.givenBag([{ key: K.coins, amount: 100 }]);
      await shop.verifyNoSelection();

      await shop.selectGoods(0);

      await shop.verifySelection({
        list: 'goods',
        key: K.healthBottle,
        price: 3 * Price.healthBottle,
        affordable: true,
        amount: 3,
      });
      await shop.verifyGoodsCellSelected(0, true);
      await shop.verifyBuyButtonReads(/^\s*(buy|купити)\s*$/i);
      await shop.verifyWalletCoins(100);
      await shop.verifyBagAmount(K.healthBottle, 0);
    });

    test('Verify the Buy button buys one unit by default and leaves the rest on the shelf', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.healthBottle, amount: 3 }]);
      await shop.givenBag([{ key: K.coins, amount: 100 }]);
      await shop.selectGoods(0);
      await shop.verifyQuantity(1);

      await shop.pressBuy();

      await shop.verifyBagAmount(K.healthBottle, 1);
      await shop.verifyWalletCoins(100 - Price.healthBottle);
      await shop.verifyTraderGoods(emptyGoods({ key: K.healthBottle, amount: 2 }));
    });

    test('Verify Max then Buy takes the whole stack, pays the price and clears the card', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.healthBottle, amount: 3 }]);
      await shop.givenBag([{ key: K.coins, amount: 100 }]);
      await shop.selectGoods(0);

      await shop.pickMaxQuantity();
      await shop.verifyQuantity(3);
      await shop.pressBuy();

      await shop.verifyBagAmount(K.healthBottle, 3);
      await shop.verifyWalletCoins(100 - 3 * Price.healthBottle);
      await shop.verifyTraderGoods(emptyGoods({ key: K.healthBottle, amount: 3, sold: true }));
      await shop.verifyNoSelection();
    });

    test('Verify selecting another good moves the card and the highlight to it', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([
        { key: K.healthBottle, amount: 3 },
        { key: K.axe, amount: 1 },
      ]);
      const axePrice = await shop.goodsTokenPrice(1);
      await shop.givenBag([{ key: K.coins, amount: axePrice + 100 }]);
      await shop.selectGoods(0);

      await shop.selectGoods(1);

      await shop.verifySelection({ list: 'goods', key: K.axe, price: axePrice, affordable: true });
      await shop.verifyGoodsCellSelected(0, false);
      await shop.verifyGoodsCellSelected(1, true);
    });

    test('Verify a good that costs too much leaves Buy disabled with no reason text and nothing spent', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([{ key: K.shield, amount: 1 }]);
      const price = await shop.goodsTokenPrice(0);
      await shop.givenBag([{ key: K.coins, amount: price - 1 }]);

      await shop.selectGoods(0);

      await shop.verifySelection({
        list: 'goods',
        key: K.shield,
        price,
        affordable: false,
      });
      await shop.verifyNoReason();
      await shop.verifyWalletCoins(price - 1);
      await shop.verifyBagAmount(K.shield, 0);
    });

    test('Verify a buyback item is selected the same way and its button buys it back at the sale price', async () => {
      const { shop } = await openStall();
      await shop.givenTrader({
        buyback: [{ key: K.sword, amount: 1, unitPrice: SWORD_SOLD_FOR }],
      });
      await shop.givenBag([{ key: K.coins, amount: SWORD_SOLD_FOR }]);
      await shop.selectBuyback(0);

      await shop.verifySelection({
        list: 'buyback',
        key: K.sword,
        price: SWORD_SOLD_FOR,
        affordable: true,
      });
      await shop.verifyBuyButtonReads(/buy back|викупити/i);
      await shop.pressBuy();

      await shop.verifyBagAmount(K.sword, 1);
      await shop.verifyWalletCoins(0);
      await shop.verifyNoSelection();
    });

    test('Verify paid new goods clear the selection', async () => {
      const { shop } = await openStall();
      await shop.givenWill(REFRESH_BASE_WILL);
      await shop.selectGoods(0);
      await shop.pressNewGoods();

      await shop.verifyGoodsSerial(1);
      await shop.verifyNoSelection();
    });
  });

  test.describe('selling and buyback', () => {
    for (const target of ['trader', 'goods'] as const) {
      test(`Verify dropping a bag item on the ${target} sells it below its token price and puts the same token on the buyback row`, async () => {
        const { shop } = await openStall();
        await shop.givenBag([{ key: K.coins, amount: 100 }]);
        const axe = await shop.givenTokenInBag(K.axe);
        await shop.verifyBuybackCount(0);

        await shop.sellByDragging(K.axe, target);

        await shop.verifySoldBelowTheTokenPrice(0, axe);
        const paid = await shop.soldFor(0);
        await shop.verifyBagAmount(K.axe, 0);
        await shop.verifyWalletCoins(100 + paid);
        await shop.verifyTraderBuyback([
          { key: K.axe, amount: 1, unitPrice: paid },
          NONE,
          NONE,
          NONE,
          NONE,
          NONE,
          NONE,
        ]);
        await shop.verifyBuybackCount(1);
        await shop.verifyBuybackCell(0, { key: K.axe, amount: 1, price: paid });
      });
    }

    test('Verify a stack is paid per item rounded down, not as a rounded total', async () => {
      const { shop } = await openStall();
      await shop.givenBag([{ key: K.healthBottle, amount: 3 }]);

      await shop.sellByDragging(K.healthBottle, 'trader');

      await shop.verifyWalletCoins(3 * StackSellValues.healthBottle);
      await shop.verifyTraderBuyback([
        { key: K.healthBottle, amount: 3, unitPrice: StackSellValues.healthBottle },
        NONE,
        NONE,
        NONE,
        NONE,
        NONE,
        NONE,
      ]);
    });

    test('Verify selling does not animate the goods: every icon in the goods grid keeps its tilt', async () => {
      const { shop } = await openStall();
      await shop.givenGoods([
        { key: K.healthBottle, amount: 3 },
        { key: K.axe, amount: 1 },
        { key: K.sword, amount: 1 },
        { key: K.shield, amount: 1 },
      ]);
      const axe = await shop.givenTokenInBag(K.axe);
      await shop.rememberGoodsTilt();

      await shop.sellByRightClick(K.axe);

      await shop.verifySoldBelowTheTokenPrice(0, axe);
      await shop.verifyWalletCoins(await shop.soldFor(0));
      await shop.verifyGoodsTiltIsUnchanged();
    });

    test('Verify a Shift-drag sells half of an odd stack and keeps the rest', async () => {
      const { shop } = await openStall();
      await shop.givenBag([{ key: K.healthBottle, amount: 5 }]);

      await shop.sellHalfByDragging(K.healthBottle, 'trader');

      await shop.verifyBagAmount(K.healthBottle, 3);
      await shop.verifyWalletCoins(2 * StackSellValues.healthBottle);
    });

    test('Verify a right click sells the whole stack', async () => {
      const { shop } = await openStall();
      const axe = await shop.givenTokenInBag(K.axe);

      await shop.sellByRightClick(K.axe);

      await shop.verifySoldBelowTheTokenPrice(0, axe);
      await shop.verifyBagAmount(K.axe, 0);
      await shop.verifyWalletCoins(await shop.soldFor(0));
    });

    test('Verify buying an item back costs what it was sold for, not its shelf price, so the purse is whole again', async () => {
      const { shop } = await openStall();
      await shop.givenBag([{ key: K.coins, amount: 100 }]);
      const axe = await shop.givenTokenInBag(K.axe);
      await shop.sellByDragging(K.axe, 'trader');
      await shop.verifySoldBelowTheTokenPrice(0, axe);
      await shop.verifyWalletCoins(100 + (await shop.soldFor(0)));

      await shop.buyBackByDragging(0);

      await shop.verifyBagAmount(K.axe, 1);
      await shop.verifyWalletCoins(100);
      await shop.verifyTraderBuyback([NONE, NONE, NONE, NONE, NONE, NONE, NONE]);
      await shop.verifyBuybackCount(0);
    });

    test('Verify a right click on the buyback row buys the item back', async () => {
      const { shop } = await openStall();
      await shop.givenTrader({
        buyback: [{ key: K.sword, amount: 1, unitPrice: SWORD_SOLD_FOR }],
      });
      await shop.givenBag([{ key: K.coins, amount: SWORD_SOLD_FOR }]);

      await shop.buyBackByRightClick(0);

      await shop.verifyBagAmount(K.sword, 1);
      await shop.verifyWalletCoins(0);
    });

    test('Verify coins cannot be sold: they stay in the bag and the buyback stays empty', async () => {
      const { shop } = await openStall();
      await shop.givenBag([{ key: K.coins, amount: 100 }]);

      await shop.sellByDragging(K.coins, 'trader');

      await new VerifyActionAlertFeature().verifyIsShownMatching(NOT_INTERESTED);
      await shop.verifyWalletCoins(100);
      await shop.verifyTraderBuyback([NONE, NONE, NONE, NONE, NONE, NONE, NONE]);
    });
  });

  test.describe('trading by tap', () => {
    test('Verify tapping a bag item shows Trading with the price, Trade sells it and Undo buys it back', async () => {
      const { shop } = await openStall();
      await shop.givenBag([{ key: K.coins, amount: 100 }]);
      const axe = await shop.givenTokenInBag(K.axe);

      await shop.selectBagItem(K.axe);
      const offered = await shop.readTradingCardPrice();
      await shop.verifyTradingCard(K.axe, offered);
      await shop.pressBuy();

      await shop.verifySoldBelowTheTokenPrice(0, axe);
      await shop.verifyBuybackCell(0, { key: K.axe, amount: 1, price: offered });
      await shop.verifyBagAmount(K.axe, 0);
      await shop.verifyWalletCoins(100 + offered);
      await shop.verifyBuybackCount(1);

      await shop.pressUndoOnToast();

      await shop.verifyBagAmount(K.axe, 1);
      await shop.verifyWalletCoins(100);
      await shop.verifyBuybackCount(0);
    });

    test('Verify Trade with All sells the whole stack and the default sells one unit', async () => {
      const { shop } = await openStall();
      await shop.givenBag([{ key: K.healthBottle, amount: 3 }]);

      await shop.selectBagItem(K.healthBottle);
      await shop.verifyQuantity(1);
      await shop.pressBuy();
      await shop.verifyBagAmount(K.healthBottle, 2);
      await shop.verifyWalletCoins(StackSellValues.healthBottle);

      await shop.selectBagItem(K.healthBottle);
      await shop.pickMaxQuantity();
      await shop.verifyQuantity(2);
      await shop.pressBuy();
      await shop.verifyBagAmount(K.healthBottle, 0);
      await shop.verifyWalletCoins(3 * StackSellValues.healthBottle);
    });
  });

  test.describe('new goods', () => {
    test('Verify Refresh is an icon button and hovering it shows the Will icon and the cost', async () => {
      const { shop } = await openStall();

      await shop.verifyRefreshIsAnIconButton();
      await shop.verifyRefreshTooltipShowsCost(REFRESH_BASE_WILL);
    });

    test('Verify one Will short refuses with a message and nothing is spent', async () => {
      const { shop } = await openStall();
      await shop.givenWill(REFRESH_BASE_WILL - 1);
      await shop.verifyNewGoodsAffordable(false);

      await shop.pressNewGoods();

      await new VerifyActionAlertFeature().verifyIsShownMatching(NOT_ENOUGH_WILL);
      await shop.verifyWill(REFRESH_BASE_WILL - 1);
      await shop.verifyGoodsSerial(0);
    });

    test('Verify one click pays the Will at once and brings the next series of goods', async () => {
      const { shop } = await openStall();
      await shop.givenWill(REFRESH_BASE_WILL);

      await shop.pressNewGoods();

      await shop.verifyWill(0);
      await shop.verifyGoodsSerial(1);
      await shop.verifyServedGoods();
    });

    test('Verify a paid refresh clears the buyback list', async () => {
      const { shop } = await openStall();
      await shop.givenWill(REFRESH_BASE_WILL);
      await shop.givenTrader({ buyback: [{ key: K.axe, amount: 1, unitPrice: AXE_SOLD_FOR }] });
      await shop.verifyBuybackCount(1);

      await shop.pressNewGoods();

      await shop.verifyTraderBuyback([NONE, NONE, NONE, NONE, NONE, NONE, NONE]);
      await shop.verifyBuybackCount(0);
    });

    test('Verify every paid refresh doubles the price, and exactly that much Will is enough', async () => {
      const { shop } = await openStall();
      await shop.givenWill(50);
      await shop.pressNewGoods();
      await shop.verifyWill(50 - REFRESH_BASE_WILL);
      await shop.verifyNewGoodsPrice(2 * REFRESH_BASE_WILL);
      await shop.verifyNewGoodsAffordable(false);

      await shop.pressNewGoods();
      await new VerifyActionAlertFeature().verifyIsShownMatching(NOT_ENOUGH_WILL);
      await shop.verifyGoodsSerial(1);
      await shop.givenWill(2 * REFRESH_BASE_WILL);
      await shop.verifyNewGoodsAffordable(true);
      await shop.pressNewGoods();

      await shop.verifyWill(0);
      await shop.verifyGoodsSerial(2);
      await shop.verifyNewGoodsPrice(4 * REFRESH_BASE_WILL);
    });

    test('Verify the price falls back to the base after a trip to the cave', async () => {
      const { shop } = await openStall();
      await shop.givenWill(50);
      await shop.pressNewGoods();
      await shop.verifyNewGoodsPrice(2 * REFRESH_BASE_WILL);

      await shop.givenTrader({ trips: 1 });

      await shop.verifyServerRefreshPrice(REFRESH_BASE_WILL);
      await shop.verifyNewGoodsPrice(REFRESH_BASE_WILL);
    });
  });

  test.describe('the server keeps the deals', () => {
    test('Verify a purchase survives a reload: the item, the purse and the sold-out cell', async () => {
      const { stall, shop } = await openStall();
      await shop.givenGoods([{ key: K.axe, amount: 1 }]);
      const price = await shop.goodsTokenPrice(0);
      await shop.givenBag([{ key: K.coins, amount: price + 100 }]);
      await shop.buyByDraggingToABagCell(0);
      await shop.verifyWalletCoins(100);

      await stall.openAfterReload();

      await shop.verifyBagAmount(K.axe, 1);
      await shop.verifyWalletCoins(100);
      await shop.verifyGoodsCellSoldOut(0, K.axe);
      await shop.verifyCoinsOnBanner(100);
    });

    test('Verify a sale survives a reload: the coins and the item waiting on the buyback row', async () => {
      const { stall, shop } = await openStall();
      const axe = await shop.givenTokenInBag(K.axe);
      await shop.sellByDragging(K.axe, 'trader');
      await shop.verifySoldBelowTheTokenPrice(0, axe);
      const paid = await shop.soldFor(0);
      await shop.verifyWalletCoins(paid);

      await stall.openAfterReload();

      await shop.verifyWalletCoins(paid);
      await shop.verifyBuybackCell(0, { key: K.axe, amount: 1, price: paid });
      await shop.verifySoldBelowTheTokenPrice(0, axe);
    });

    test('Verify paid new goods survive a reload: the same series, the lower Will and the higher price', async () => {
      const { stall, shop } = await openStall();
      await shop.givenWill(50);
      await shop.pressNewGoods();
      await shop.verifyGoodsSerial(1);

      await stall.openAfterReload();

      await shop.verifyGoodsSerial(1);
      await shop.verifyWill(50 - REFRESH_BASE_WILL);
      await shop.verifyNewGoodsPrice(2 * REFRESH_BASE_WILL);
    });
  });
});
