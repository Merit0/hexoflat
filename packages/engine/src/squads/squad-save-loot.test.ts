import { describe, expect, it } from 'vitest';
import { type ISerializedHexMap } from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { findSquad } from './squad-state';
import { idAt, squadWorld } from './squad-test-setup';
import { testTokens } from '../world/game-boards-test-setup';
import { boardFromJson } from '../world/game-boards';
import { servedTop } from '../world/served-tile-test-setup';

const AT = { columnIndex: 4, rowIndex: 4 };

describe('REQ-LOOT-108 a map saved before squad.loot was removed still loads', () => {
  it.skip('ignores the old loot key on the squad token and drops it on the next save', () => {
    const state = squadWorld({
      squads: [{ key: HEXOBJECT_KEYS.SKELETON_PACK, at: AT }],
      hero: { columnIndex: 3, rowIndex: 4 },
    });
    const saved = JSON.parse(JSON.stringify(state.map.toJSON())) as ISerializedHexMap;
    const tile = saved.tiles.find(
      (t) =>
        t.coordinates?.columnIndex === AT.columnIndex && t.coordinates.rowIndex === AT.rowIndex,
    )!;
    const squad = (servedTop(tile) as unknown as { creature: { squad: Record<string, unknown> } })
      .creature.squad;
    squad.loot = HEXOBJECT_KEYS.SWORD;

    const loaded = boardFromJson(saved, 0, { tokens: testTokens() });
    const found = findSquad(loaded, idAt(HEXOBJECT_KEYS.SKELETON_PACK, AT));
    expect(found?.squad.creature.squad?.members).toEqual(['skeleton-warrior', 'skeleton-warrior']);
    expect(JSON.stringify(loaded.toJSON())).not.toContain('"loot":"sword"');
  });
});
