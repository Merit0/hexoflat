import { describe, expect, it } from 'vitest';
import { campObjectSpots } from '../content/boards/camp-object-spot';
import { EHexActionType } from '../enums/hex-action-type';
import { emptyInventoryState, mintItem } from '../inventory/inventory-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { getHexNeighbors } from '../utils/hex-utils';
import { HERO, runOf, snapshotOf } from '../chests/chest-test-setup';
import { exploreCells } from '../world/exploration-test-setup';
import { productionGame } from '../world/game-boards-test-setup';
import { createServerWorldWithoutHero, teleportHero } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { drawnTokenId } from '../world/token-ids';
import { withTokensLaidOut } from '../world/token-layout';
import type { WorldRun } from '../world/world-commands';
import { HAND, viewOf } from './back-face-test-setup';
import { actOnToken } from './interact';

const [CHEST] = campObjectSpots(HEXOBJECT_KEYS.STASH_CHEST);
const BESIDE = getHexNeighbors(CHEST)[0];
const FAR = { columnIndex: CHEST.columnIndex + 2, rowIndex: CHEST.rowIndex };
const CHEST_ID = drawnTokenId('camp', CHEST);

function campWithHeroAt(at: IHexCoordinates) {
  const bare = createServerWorldWithoutHero(
    'camping',
    'camp',
    'seed',
    HERO,
    NO_GEAR,
    productionGame(),
  );
  const world = withTokensLaidOut(bare, 'DRAWN');
  exploreCells(world.map, CHEST);
  teleportHero(world, at);
  return world;
}

const open = (run: WorldRun, toolId = HAND) =>
  actOnToken(run, { toolId, targetId: CHEST_ID, action: EHexActionType.OPEN });

describe('REQ-CAMP-OBJECT-002 the hand opens the stash chest', () => {
  it('REQ-CAMP-OBJECT-002 offers OPEN to each free hand', () => {
    expect(viewOf(campWithHeroAt(BESIDE), CHEST_ID)?.options).toEqual([
      { toolId: `${HERO}:hand:weapon`, action: 'OPEN' },
      { toolId: `${HERO}:hand:shield`, action: 'OPEN' },
    ]);
  });

  it('REQ-CAMP-OBJECT-002 opens for free and changes neither the camp nor the hero', () => {
    const run = runOf(campWithHeroAt(BESIDE));
    const before = snapshotOf(run.world);

    const outcome = open(run);

    expect(outcome).toMatchObject({
      ok: true,
      events: [{ type: 'STASH_OPENED', payload: { heroId: HERO, tokenId: CHEST_ID } }],
    });
    expect(outcome.ok && outcome.progress).toEqual(run.progress);
    expect(outcome.ok && outcome.inventory).toEqual(run.inventory);
    expect(snapshotOf(run.world)).toBe(before);
  });

  it('REQ-CAMP-OBJECT-003 refuses a hero who does not stand beside the chest', () => {
    expect(open(runOf(campWithHeroAt(FAR)))).toMatchObject({ ok: false, code: 'NOT_ADJACENT' });
  });

  it('REQ-CAMP-OBJECT-003 a hand that holds an axe does not open the chest', () => {
    const inventory = emptyInventoryState(HERO);
    const axe = mintItem(inventory, HEXOBJECT_KEYS.AXE, 1);
    const run = runOf(campWithHeroAt(BESIDE), {
      inventory: { ...inventory, equip: { ...inventory.equip, weapon: axe } },
    });

    expect(open(run, axe.id)).toMatchObject({ ok: false, code: 'INVALID_ACTION' });
    expect(open(run)).toMatchObject({ ok: false, code: 'INVALID_ACTION' });
    expect(open(run, `${HERO}:hand:shield`)).toMatchObject({ ok: true });
  });
});
