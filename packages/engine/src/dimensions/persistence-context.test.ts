import { restoreTestWorldBattle } from '../world/battle-world-test-setup';
import { describe, expect, it } from 'vitest';
import { ETokenType } from '../abstraction/hexobject-abstraction';
import { emptyInventoryState, mintItem } from '../inventory/inventory-state';
import { sampleToken } from '../tokens/token-test-setup';
import { HexMapBuilder } from '../map/builders/hex-map-builder';
import { serializeState, deserializeState } from '../commands/snapshot';
import { serializeWorld, deserializeWorld } from '../world/server-world';
import { createServerWorld } from '../world/open-board';
import { projectBattleForViewer } from '../battle/projection';
import { fight, warrior } from '../battle/collect-test-setup';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testGame } from '../world/game-boards-test-setup';
import { tokenOn } from '../world/token-commands';

describe('D5 persistence source and identity', () => {
  it('preserves owned legacy attributes, ids and generator versions through snapshots', () => {
    const map = new HexMapBuilder(testGame()).name('dimension-save').width(2).height(1).build();
    const token = sampleToken({
      tokenType: ETokenType.SPARK,
      mapTier: 4,
      generatorVersion: 2,
      attributes: [{ key: 'wisdom', value: 2 }],
    });
    const inventory = emptyInventoryState('hero');
    inventory.equip.weapon = { ...mintItem(inventory, 'sword', 1), token };
    putTestToken(
      map,
      map.tiles[0],
      HexObjectFactory.create(fixtureTokenId('sword', map.tiles[0].coordinates), 'sword', {
        token,
      }),
    );
    const legacy: Record<string, unknown> = { ...token };
    delete legacy.dimension;
    delete legacy.baseKey;
    Object.assign(inventory.equip.weapon, { token: legacy });
    Object.assign(tokenOn(map, map.tiles[0])!, { token: legacy });
    const payload = serializeState({ map, heroes: {}, inventory });
    const restored = deserializeState(payload, 0, testGame());
    expect(restored.inventory!.equip.weapon!.token).toEqual(token);
    expect(tokenOn(restored.map, restored.map.tiles[0])!.token).toEqual(token);
    expect(deserializeState(serializeState(restored), 0, testGame()).inventory).toEqual(
      restored.inventory,
    );
  });

  it('fills missing battle source from its saved world while retaining an existing source', () => {
    const world = createServerWorld(
      'cave',
      'legacy-battle',
      'private-world-seed',
      'hero',
      NO_GEAR,
      testGame(),
    );
    const battle = fight([warrior('w', { columnIndex: 10, rowIndex: 8 })]);
    delete battle.dropContext;
    world.battle = battle;
    world.dropContext = { tokenType: ETokenType.GLOOM, mapTier: 4 };
    const restored = restoreTestWorldBattle(
      world,
      deserializeWorld(serializeWorld(world), 0, testGame()),
    );
    expect(restored.battle!.dropContext).toEqual(world.dropContext);
    const view = projectBattleForViewer(restored.battle!, 'heroes');
    expect(view.dimension).toBe('underworld');
    expect(view).not.toHaveProperty('dropContext');
    expect(view).not.toHaveProperty('tokenSecret');
    expect(view).not.toHaveProperty('seed');
    restored.battle!.dropContext = { tokenType: ETokenType.IDOL, mapTier: 2 };
    const again = deserializeWorld(serializeWorld(restored), 0, testGame());
    expect(again.battle!.dropContext).toEqual({ tokenType: 'idol', mapTier: 2 });
  });
});
