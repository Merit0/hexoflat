import { expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { HERO, NORTH, enter, mapOf } from '../delves/delve-test-setup';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState } from '../inventory/inventory-state';
import { productionGame } from './game-boards-test-setup';
import { createServerWorldWithoutHero } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { recoverLostLevel } from './recover-lost-level';
import { tokenCellOf } from './token-commands';

it('REQ-RETURN-030 a lost level frees its cave, closes the hero portal and clears the camp', () => {
  const { delves } = enter(undefined, NORTH);
  const lost = mapOf(delves, NORTH);
  const game = productionGame();
  const camp = createServerWorldWithoutHero('camping', 'camp', 'seed', HERO, NO_GEAR, game);
  const disc = HexObjectFactory.create('play:t2', 'hero-portal-endpoint');
  game.croupier.restoreToken(camp.map, { columnIndex: 8, rowIndex: 7 }, disc);
  const progress = {
    ...emptyProgressState(HERO),
    delves,
    heroPortal: {
      origin: { mapId: lost, tokenId: 'play:t1' },
      camp: { mapId: 'camp', tokenId: 'play:t2' },
      expiresAt: 1,
    },
  };

  const recovered = recoverLostLevel(progress, emptyInventoryState(HERO), lost, (id) =>
    id === 'camp' ? camp : null,
  );

  expect(recovered.removed).toEqual([lost]);
  expect(recovered.progress.delves?.records).toEqual({});
  expect(recovered.progress.heroPortal).toBeUndefined();
  expect(tokenCellOf(camp.map, 'play:t2')).toBeNull();
  expect(progress.heroPortal).toBeDefined();
});
