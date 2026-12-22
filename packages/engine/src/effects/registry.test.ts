import { describe, expect, it } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { buildHero } from '../commands/command-test-context';
import { HEX_ENGINE_COMMAND_SCHEMAS } from '../commands/hex-engine-commands';
import { PLAYER_COMMAND_SCHEMAS } from '../aggregates/player-commands';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { HeroState } from '../hero-movement/hero-state';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import type { Engagement } from '../squads/engagement';
import { applyEffectsCommand, ApplyEffectsCommandSchema } from './apply-effects';
import { EFFECTS, type Effect } from './registry';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { coverTestToken, putTestToken, testBoard, testCell } from '../world/game-boards-test-setup';
import { concealedTokenOn, tokenOn } from '../world/token-commands';

const target = { columnIndex: 2, rowIndex: 1 };
const hero = buildHero({ coordinates: { columnIndex: 1, rowIndex: 1 } });

function fixture(key?: THexobjectKey) {
  const tile = testCell(target);
  const neighbour = testCell(hero.coordinates);
  const map = testBoard({ cells: [tile, neighbour] });
  if (key) putTestToken(map, tile, HexObjectFactory.create(fixtureTokenId(key, target), key));
  const state = {
    map,
    heroes: { [hero.id]: hero } as Record<string, HeroState>,
    engagement: undefined as Engagement | undefined,
  };
  return { tile, neighbour, state };
}

function coverWithDescent(map: HexMapModel, tile: HexTileModel): void {
  const descent = HexObjectFactory.create(
    fixtureTokenId(HEXOBJECT_KEYS.DELVE_DESCENT, target),
    HEXOBJECT_KEYS.DELVE_DESCENT,
  );
  coverTestToken(map, tile, descent);
}

function command(...effects: Effect[]) {
  return { type: 'APPLY_EFFECTS', payload: { effects } } as const;
}

function applied(effectId: Effect['effectId']) {
  return { type: 'EFFECT_APPLIED', payload: { effectId, target } };
}

describe('REQ-DELVE-016 board effects registry', () => {
  it('registers the schema, runner and table rule for each effect', () => {
    expect(Object.keys(EFFECTS)).toEqual(['reveal-object', 'remove-object', 'clear-fog', 'unlock']);
    for (const [id, definition] of Object.entries(EFFECTS)) {
      const effect = {
        effectId: id,
        target,
      };
      expect(definition.id).toBe(id);
      expect(definition.tableRule.trim()).not.toBe('');
      expect(typeof definition.run).toBe('function');
      expect(definition.schema.parse(effect)).toEqual(effect);
      expect(definition.schema.safeParse({ ...effect, target: null }).success).toBe(false);
    }
  });

  it('APPLY_EFFECTS is internal and validates the whole batch before applying changes', () => {
    const { tile, state } = fixture();
    expect(HEX_ENGINE_COMMAND_SCHEMAS).not.toHaveProperty('APPLY_EFFECTS');
    expect(PLAYER_COMMAND_SCHEMAS).not.toHaveProperty('APPLY_EFFECTS');
    const batch = command(
      { effectId: 'clear-fog', target },
      { effectId: 'unlock', target: { ...target, columnIndex: Number.NaN } },
    );
    expect(ApplyEffectsCommandSchema.safeParse(batch).success).toBe(false);
    expect(() => applyEffectsCommand(state, batch)).toThrow();
    expect(tile.isRevealed).toBe(false);
  });

  it('reveal-object plans a pure change and replaces the cover when applied', () => {
    const { tile, state } = fixture(HEXOBJECT_KEYS.STONE_WALL);
    const descent = HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.DELVE_DESCENT, target),
      HEXOBJECT_KEYS.DELVE_DESCENT,
    );
    coverTestToken(state.map, tile, descent);
    const effect = { effectId: 'reveal-object', target } as const;

    expect(EFFECTS['reveal-object'].run({ tile, world: state }, effect)?.events).toEqual([
      applied('reveal-object'),
    ]);
    expect(concealedTokenOn(state.map, tile)).toBe(descent);
    expect(tokenOn(state.map, tile)?.hexobjectKey).toBe(HEXOBJECT_KEYS.STONE_WALL);
    expect(applyEffectsCommand(state, command(effect)).events).toEqual([applied('reveal-object')]);
    expect(tokenOn(state.map, tile)).toBe(descent);
    expect(concealedTokenOn(state.map, tile)).toBeNull();
    expect(tile.isRevealed).toBe(false);
  });

  it('remove-object clears the target, including any hidden object and cover, only once', () => {
    const { tile, state } = fixture(HEXOBJECT_KEYS.STONE_WALL);
    coverWithDescent(state.map, tile);
    const effect = { effectId: 'remove-object', target } as const;
    expect(applyEffectsCommand(state, command(effect, effect)).events).toEqual([
      applied('remove-object'),
    ]);
    expect(tokenOn(state.map, tile)).toBeNull();
    expect(concealedTokenOn(state.map, tile)).toBeNull();
    expect(tile.movementBlocked).toBe(false);
  });

  it('clear-fog reveals only the targeted hex and never reveals its hidden object', () => {
    const { tile, neighbour, state } = fixture();
    coverWithDescent(state.map, tile);
    const effect = { effectId: 'clear-fog', target } as const;
    expect(applyEffectsCommand(state, command(effect)).events).toEqual([applied('clear-fog')]);
    expect(tile.isRevealed).toBe(true);
    expect(concealedTokenOn(state.map, tile)?.hexobjectKey).toBe(HEXOBJECT_KEYS.DELVE_DESCENT);
    expect(tokenOn(state.map, tile)).toBeNull();
    expect(neighbour.isRevealed).toBe(false);
  });

  it('unlock changes the construction lock without uncovering the object', () => {
    const { tile, state } = fixture(HEXOBJECT_KEYS.STONE_WALL);
    const descent = HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.DELVE_DESCENT, target),
      HEXOBJECT_KEYS.DELVE_DESCENT,
    );
    if (descent.groupType !== EHexobjectGroup.CONSTRUCTION) throw new Error('Not a construction');
    descent.construction.isLocked = true;
    coverTestToken(state.map, tile, descent);
    const effect = { effectId: 'unlock', target } as const;

    expect(applyEffectsCommand(state, command(effect)).events).toEqual([applied('unlock')]);
    expect(concealedTokenOn(state.map, tile)).toMatchObject({
      construction: { isLocked: false },
    });
    expect(tokenOn(state.map, tile)?.hexobjectKey).toBe(HEXOBJECT_KEYS.STONE_WALL);
  });
});
