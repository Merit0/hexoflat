import { AXIAL_DIRS, axialToOffset, coordinateKey, type Axial } from '../utils/hex-utils';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { lootRefusal, type LootRefusal } from './loot-refusal';
import type { LootDrop } from './loot-table';
import { withToken } from '../tokens/token-entry';

export interface LootNeighbour {
  hex: Axial;
  free: boolean;
}

export interface PlaceLootInput {
  target: Axial;
  entry: Axial;
  neighbours: readonly LootNeighbour[];
  drops: readonly (readonly LootDrop[])[];
  useVacatedEntry?: boolean;
}

export interface LootPlacement {
  hex: Axial;
  itemKey: LootDrop['itemKey'];
  amount: number;
  guaranteed: boolean;
  token?: LootDrop['token'];
}

export type PlaceLootResult =
  | { kind: 'placed'; placements: LootPlacement[]; toBag: LootDrop[] }
  | { kind: 'refused'; refusal: LootRefusal };

const DIRECTION_COUNT = AXIAL_DIRS.length;

function directionIndexOf(target: Axial, hex: Axial): number {
  return AXIAL_DIRS.findIndex((dir) => target.q + dir.q === hex.q && target.r + dir.r === hex.r);
}

function screenClockwiseFrom(entryIndex: number): number[] {
  return Array.from({ length: DIRECTION_COUNT - 1 }, (_, step) => {
    return (entryIndex - 1 - step + DIRECTION_COUNT * 2) % DIRECTION_COUNT;
  });
}

function freePlaces(input: PlaceLootInput): Axial[] {
  const entryIndex = directionIndexOf(input.target, input.entry);
  if (entryIndex < 0) throw new RangeError('loot entry hex must neighbour the target');
  const free = new Set<string>();
  for (const neighbour of input.neighbours) {
    if (directionIndexOf(input.target, neighbour.hex) < 0) {
      throw new RangeError('loot neighbours must all touch the target');
    }
    if (neighbour.free) free.add(coordinateKey(axialToOffset(neighbour.hex)));
  }
  return screenClockwiseFrom(entryIndex)
    .map((index) => ({
      q: input.target.q + AXIAL_DIRS[index].q,
      r: input.target.r + AXIAL_DIRS[index].r,
    }))
    .filter((hex) => free.has(coordinateKey(axialToOffset(hex))));
}

function mergeCoins(drops: readonly LootDrop[]): LootDrop[] {
  const merged: LootDrop[] = [];
  let coins: LootDrop | null = null;
  for (const drop of drops) {
    if (drop.itemKey !== HEXOBJECT_KEYS.COINS) {
      merged.push({ ...drop });
    } else if (coins) {
      coins.amount += drop.amount;
      coins.guaranteed = coins.guaranteed || drop.guaranteed;
    } else {
      coins = { ...drop };
      merged.push(coins);
    }
  }
  return merged;
}

function split(
  drops: readonly LootDrop[],
  places: number,
): { placed: LootDrop[]; toBag: LootDrop[] } {
  let guaranteedLeft = Math.min(places, drops.filter((drop) => drop.guaranteed).length);
  let rolledLeft = places - guaranteedLeft;
  const placed: LootDrop[] = [];
  const toBag: LootDrop[] = [];
  for (const drop of drops) {
    if (drop.guaranteed) {
      if (guaranteedLeft > 0) {
        guaranteedLeft -= 1;
        placed.push(drop);
      } else {
        toBag.push(drop);
      }
    } else if (rolledLeft > 0) {
      rolledLeft -= 1;
      placed.push(drop);
    }
  }
  return { placed, toBag };
}

export function placeLoot(input: PlaceLootInput): PlaceLootResult {
  const places = freePlaces(input);
  const drops = mergeCoins(input.drops.flat());
  const { placed, toBag } = split(drops, places.length);
  if (places.length === 0 && toBag.length === 0) {
    return { kind: 'refused', refusal: lootRefusal('NO_ROOM_FOR_LOOT') };
  }
  if (input.useVacatedEntry && places.length >= 2) {
    const rolledPlaced = placed.filter((drop) => !drop.guaranteed).length;
    const overflow = drops.filter((drop) => !drop.guaranteed).slice(rolledPlaced);
    if (overflow.length === 1 || (overflow.length > 1 && places.length >= 3)) {
      places.push(input.entry);
      placed.push(overflow[0]);
    }
  }
  const placements = placed.map((drop, index) =>
    withToken(
      {
        hex: { ...places[index] },
        itemKey: drop.itemKey,
        amount: drop.amount,
        guaranteed: drop.guaranteed,
      },
      drop.token,
    ),
  );
  return { kind: 'placed', placements, toBag };
}
