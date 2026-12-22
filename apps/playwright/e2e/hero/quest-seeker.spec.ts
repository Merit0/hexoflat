import { test } from '@fixtures';
import { EquipmentWillFeature } from '@features/world/equipment-will.feature';
import { OpenCampingMapFeature } from '@features/world/open-camping-map.feature';
import { QuestBoardFeature } from '@features/world/quest-board.feature';

const ENTRY = 20;
const SHORT_OF_ENTRY = ENTRY - 1;

async function openBoard() {
  await new OpenCampingMapFeature().open();
  const quests = new QuestBoardFeature();
  await quests.open();
  return quests;
}

test.describe.skip('Treasure Seeker cards @needs-tokens:tool', { tag: ['@hero'] }, () => {
  test.describe.configure({ timeout: 120_000 });

  test('Verify the First Trail rule states its four prices and no total', async () => {
    const quests = await openBoard();
    const offer = await quests.offer('seeker-1');

    await quests.verifyRule(offer.id, [
      'Entry costs 20 Will',
      'Every step costs 1 Will',
      'step back costs 3',
      `${offer.goal.target} steps long`,
    ]);
    await quests.verifyCardTextAbsent(offer.id, /total|усього|разом/i);
  });

  test('Verify the second trail is not on the board until the first is done', async () => {
    const quests = await openBoard();

    await quests.verifyTemplateAbsent('seeker-2');
  });

  test('Verify START is refused with a reason when the Will is below the entry price', async () => {
    const quests = await openBoard();
    const offer = await quests.offer('seeker-1');

    await new EquipmentWillFeature().setWill(SHORT_OF_ENTRY);

    await quests.verifyStartDisabled(offer.id, true);
    await quests.verifyShortOfWillReason(offer.id, true);
  });
});
