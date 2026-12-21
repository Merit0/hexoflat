import { test } from '@fixtures';
import { BattleFlowFeature } from '@features/world/battle-flow.feature';

test.describe('battle flow', { tag: ['@combat'] }, () => {
  test.skip('Verify the initiative runs from token 1 up and the battle controls carry no stage bar @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad();
    await battle.verifyInitiativeRunsFromTheLowestToken();
    await battle.verifyInitiativeChipsMatchTheCreatures();
    await battle.verifyOnlyApprovedHexesOnTheField();
    await battle.verifyNoStageBarOrBlockButton();
  });

  test.skip('Verify an enemy that picks the hero waits where it stands while the hero holds the block window @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ withShield: true });
    await battle.giveEnemyTheTurn();
    await battle.waitForTheBlockWindow();
    await battle.verifyTheEnemyStandsStillWhileTheHeroBlocks();
    await battle.verifyNoEndTurnButtonInTheWindow();
  });

  test.skip('Verify taking the hit lands it, wounds the hero and brings the enemy beside him @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ withShield: true });
    await battle.giveEnemyTheTurn();
    await battle.waitForTheBlockWindow();
    await battle.takeTheHit();
    await battle.verifyTheHitLandedAndTheEnemyWalkedUp();
    await battle.verifyTheHeroBoardFollowsTheDamageAtOnce();
  });

  test.skip('Verify the battle writes its strikes to the Events tab @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ withShield: true });
    await battle.giveEnemyTheTurn();
    await battle.waitForTheBlockWindow();
    await battle.takeTheHit();
    await battle.verifyTheHitLandedAndTheEnemyWalkedUp();
    await battle.verifyTheBattleIsInTheEventsLog();
  });

  test.skip('Verify the block window closes by itself after five seconds and the hit lands @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ withShield: true });
    await battle.giveEnemyTheTurn();
    await battle.waitForTheBlockWindow();
    await battle.verifyTheHitLandedAndTheEnemyWalkedUp();
  });

  test.skip('Verify a shield raised through the tool hex is counted and the outcome matches the wounds @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ withShield: true });
    await battle.giveEnemyTheTurn();
    await battle.waitForTheBlockWindow();
    await battle.putAShieldThroughTheToolHex();
    await battle.verifyTheTrueShieldHexIsShownAfterTheHit();
    await battle.verifyTheWindowClosedByItselfAndTheHitIsConsistent();
  });

  test.skip('Verify reloading in the middle of the block window does not freeze the battle @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ withShield: true });
    await battle.giveEnemyTheTurn();
    await battle.waitForTheBlockWindow();
    await battle.reloadInTheMiddleOfTheWindow();
    await battle.verifyTheBattleDoesNotFreezeAfterTheReload();
  });

  test.skip('Verify the hero picks an enemy from where he stands and walks up only after the block @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad();
    await battle.giveHeroTheTurn();
    await battle.aimTheHandAtAnEnemyAndStrike();
    await battle.chooseTheStrikeHexWhenAsked();
    await battle.verifyTheHeroWalkedUpAfterTheBlock();
  });

  test.skip('Verify a bone court battle shows the skeleton king with his own sprite @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleAgainstTheBoneCourtAndVerifyTheKingSprite();
  });

  test.skip('Verify a hurt hero shows the same hearts in the battle as on the hero board @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ hurtHero: true });
    await battle.verifyTheBattleHeartsMatchTheHeroBoard();
  });

  test.skip('Verify USE on a return scroll during a battle tells the player it cannot be used @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ withScroll: true });
    await battle.pressUseOnTheScrollDuringTheBattle();
    await battle.verifyTheBattleRefusesTheScroll();
  });

  test.skip('Verify a melee swing hurts every enemy beside the hero, not only the one he picked @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ squad: 'bone-court' });
    await battle.giveHeroTheTurn();
    await battle.crowdTheHeroWithTwoEnemies();
    await battle.aimTheHandAtAnEnemyAndStrike();
    await battle.chooseTheStrikeHexWhenAsked();
    await battle.verifyTheOtherEnemyBesideTheHeroWasHurtToo();
  });

  test.skip('Verify the swing reaches only the enemies beside the hero, not one two hexes away @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ squad: 'bone-court' });
    await battle.giveHeroTheTurn();
    await battle.crowdTheHeroWithOneBesideAndOneFar();
    await battle.aimTheHandAtAnEnemyAndStrike();
    await battle.chooseTheStrikeHexWhenAsked();
    await battle.verifyOnlyTheEnemiesBesideTheHeroWereSwept();
  });

  test.skip('Verify the cost panel shows the attack price and the Will really spent equals it @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ squad: 'bone-court' });
    await battle.giveHeroTheTurn();
    await battle.crowdTheHeroWithTwoEnemies();
    await battle.hoverTheNearestEnemyWithTheWeapon();
    await battle.rememberTheDisplayedCost();
    await battle.pressTheToolAction();
    await battle.waitForTheAimToTimeOut();
    await battle.verifyTheWillSpentEqualsTheShownCost();
  });

  test.skip('Verify the cost panel shows nothing for the weapon over an empty hex @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad();
    await battle.giveHeroTheTurn();
    await battle.hoverAnEmptyHexWithTheWeapon();
    await battle.verifyTheCostIsZero();
  });

  test.skip('Verify the cost turns red when the next action costs more than the Will left @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ squad: 'bone-court' });
    await battle.giveHeroTheTurn();
    await battle.crowdTheHeroWithTwoEnemies();
    await battle.giveHeroTheTurnWithWill(3);
    await battle.hoverTheNearestEnemyWithTheWeapon();
    await battle.verifyTheCostIsRed(7);
  });

  test.skip('Verify a walk shows its path price, charges exactly that, and UNDO gives it back @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad();
    await battle.giveHeroTheTurn();
    await battle.hoverAFreeHexToWalk();
    await battle.rememberTheDisplayedCost();
    await battle.tapTheHexToWalk();
    await battle.verifyTheHeroWalkedAndPaidTheShownCost();
    await battle.undoTheStep();
  });

  test.skip('Verify END TURN passes the turn on to the next creature @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad();
    await battle.giveHeroTheTurn();
    await battle.endTheTurn();
  });

  test.skip('Verify shields are capped by the shield in hand and a tap on a raised one takes it down @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ withShield: true });
    await battle.giveEnemyTheTurn();
    await battle.waitForTheBlockWindow();
    await battle.holdTheWindowOpen();
    await battle.tapShieldHexes(2);
    await battle.verifyShieldsRaised(1, 1);
    await battle.tapTheRaisedShieldAgain();
    await battle.verifyShieldsRaised(0, 1);
  });

  test.skip('Verify the tool hex lifts the shield it just raised @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ withShield: true });
    await battle.giveEnemyTheTurn();
    await battle.waitForTheBlockWindow();
    await battle.putAShieldThroughTheToolHex();
    await battle.liftTheShieldWithTheToolHex();
    await battle.verifyShieldsRaised(0, 1);
  });

  test.skip('Verify an aim that is not chosen runs out and the hero strikes from where he stands @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad({ squad: 'bone-court' });
    await battle.giveHeroTheTurn();
    await battle.crowdTheHeroWithTwoEnemies();
    await battle.hoverTheNearestEnemyWithTheWeapon();
    await battle.pressTheToolAction();
    await battle.waitForTheAimToTimeOut();
    await battle.verifyTheHeroStandsBesideTheTargetAfterTheAim();
  });

  test.skip('Verify losing a battle closes it and brings the hero home alive @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad();
    await battle.loseTheBattleAndLeave();
    await battle.verifyTheDefeatSentTheHeroHome();
  });

  test.skip('Verify a hero who fell and left the game without LEAVE BATTLE wakes up at the camp @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad();
    await battle.fallInBattleAndReloadWithoutLeaving();
    await battle.verifyTheDefeatSentTheHeroHome();
  });

  test.skip('Verify the hero falling closes the tool hex and every panel before he goes home @needs-tokens:squads', async () => {
    const battle = new BattleFlowFeature();

    await battle.startBattleNextToTheSquad();
    await battle.giveHeroTheTurn();
    await battle.fallInBattleWithTheToolHexOpen();
    await battle.verifyTheDefeatClosedTheToolHexAndEveryPanel();
    await battle.leaveTheBattleAfterTheDefeat();
    await battle.verifyTheDefeatSentTheHeroHome();
    await battle.verifyTheDefeatClosedTheToolHexAndEveryPanel();
  });
});
