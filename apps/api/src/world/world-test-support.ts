export { EHexActionType as EHexActionTypeForTests } from '@hexoflat/engine/enums/hex-action-type';
export { serializeWorld, serializeWorldDocument } from '@hexoflat/engine';
import { openBoard, type ServerWorld } from '@hexoflat/engine';
import { deserializeWorld as readProjection } from '@hexoflat/engine/world/server-world';
import { HEXOBJECT_KEYS, type THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { MAP_BOUND_WORLD_COMMANDS } from '@hexoflat/engine/aggregates/world-player-commands';
import { applyEffectsCommand } from '@hexoflat/engine/effects/apply-effects';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { coveredOrTopTokenOn } from '@hexoflat/engine/world/token-commands';

export function deserializeWorld(raw: unknown, now: number): ServerWorld {
  if (!(raw as { format?: unknown }).format) return readProjection(raw, now, testGame());
  return openBoard(
    { kind: 'STORED', document: raw, now },
    { heroId: 'test-reader', sight: { equip: {} }, game: testGame() },
  );
}

const MAP_BOUND: ReadonlySet<string> = new Set(MAP_BOUND_WORLD_COMMANDS);

export function onHeldMap(
  type: string,
  payload: Record<string, unknown>,
  progressState: unknown,
): Record<string, unknown> {
  if (!MAP_BOUND.has(type) || 'expectedMapId' in payload) return payload;
  const presence = (progressState as { presence?: { mapId: string } | null }).presence;
  return { ...payload, expectedMapId: presence?.mapId ?? 'no-map-held' };
}

type Relocator = {
  relocateFixture(userId: string, heroId: string, raw: unknown): Promise<unknown>;
};

export async function placeHeroIn(
  world: Relocator,
  userId: string,
  heroId: string,
  locationKey: string,
): Promise<void> {
  const previous = process.env.HEXOFLAT_E2E_FIXTURES;
  process.env.HEXOFLAT_E2E_FIXTURES = '1';
  try {
    await world.relocateFixture(userId, heroId, { locationKey });
  } finally {
    if (previous === undefined) delete process.env.HEXOFLAT_E2E_FIXTURES;
    else process.env.HEXOFLAT_E2E_FIXTURES = previous;
  }
}

export function standBesideObject(
  held: ServerWorld,
  key: THexobjectKey,
): { columnIndex: number; rowIndex: number } {
  const gate = held.map.tiles.find(
    (tile) => coveredOrTopTokenOn(held.map, tile)?.hexobjectKey === key,
  )!;
  if (gate.coveredTokenId !== null)
    applyEffectsCommand(
      { map: held.map, heroes: {} },
      {
        type: 'APPLY_EFFECTS',
        payload: { effects: [{ effectId: 'reveal-object', target: gate.coordinates }] },
      },
    );
  const near = new Set(getHexNeighbors(gate.coordinates).map(coordinateKey));
  const stand = held.map.tiles.find(
    ({ coordinates, tokenId, terrain }) =>
      near.has(coordinateKey(coordinates)) && tokenId === null && terrain === 'ground',
  )!;
  gate.isRevealed = true;
  held.heroCoordinates = { ...stand.coordinates };
  return gate.coordinates;
}

export const DESCENT = HEXOBJECT_KEYS.DELVE_DESCENT;
