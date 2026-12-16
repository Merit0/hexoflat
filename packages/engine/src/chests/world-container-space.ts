import { revealHeroSight } from '../map/hero-fog';
import {
  emptiedContainer,
  openInSpace,
  type ContainerPrice,
  type ContainerRefusal,
  type ContainerSpace,
  type ContainerState,
  type SpaceApplied,
} from '../containers';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { applySpreadPlan } from '../loot';
import { withToken } from '../tokens/token-entry';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { axialToOffset, coordinateKey, offsetToAxial } from '../utils/hex-utils';
import {
  CHEST_REFUSAL_MESSAGES,
  rejectedLoot,
  type ChestRefusal,
  type ChestWorld,
} from './open-chest';
import { chestNeighbours, rollChestLoot } from './plan-chest-loot';
import { accessRefusal } from '../containers/open-container';
import { grantDelveKey } from '../delves/delve-keys';
import type { IInventoryDraft } from '../inventory/apply-stock';
import type { SquadWorld } from '../squads/squad-actions';
import { applyEffectsCommand } from '../effects/apply-effects';
import { changeTokenState, placeToken, tokenIdOn, tokenOn } from '../world/token-commands';

const LOOT_TARGET_KEYS: readonly THexobjectKey[] = [
  HEXOBJECT_KEYS.CHEST,
  HEXOBJECT_KEYS.CHEST_OPEN,
  HEXOBJECT_KEYS.GRAVE,
];

function tileAt(world: ChestWorld, at: IHexCoordinates) {
  return world.map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(at));
}

function tokenAt(world: ChestWorld, at: IHexCoordinates) {
  const tile = tileAt(world, at);
  return tile ? tokenOn(world.map, tile) : null;
}

export function worldChestSpace(
  actionType: EHexActionType,
  withKey = false,
): ContainerSpace<ChestWorld, IHexCoordinates, 'NO_HERO'> {
  return {
    preconditions: (world, heroId) => (world.heroes[heroId] ? null : 'NO_HERO'),
    actorAt: (world, heroId) => offsetToAxial(world.heroes[heroId].coordinates),
    standsOnContainer: (world, heroId) => {
      const key = tokenAt(world, world.heroes[heroId].coordinates)?.hexobjectKey;
      return !!key && LOOT_TARGET_KEYS.includes(key);
    },
    containerAt: (world, target): ContainerState | null => {
      const key = tokenAt(world, target)?.hexobjectKey;
      if (key !== HEXOBJECT_KEYS.CHEST && key !== HEXOBJECT_KEYS.CHEST_OPEN) return null;
      const stored = tokenAt(world, target)?.container;
      return {
        id: coordinateKey(target),
        kind: 'chest',
        at: offsetToAxial(target),
        contents: stored?.contents ?? null,
        status: stored?.status ?? (key === HEXOBJECT_KEYS.CHEST ? 'full' : 'empty'),
      };
    },
    neighbours: (world, container) => chestNeighbours(world.map, container.at),
    rollContents: (world, container) => {
      const tile = tileAt(world, axialToOffset(container.at))!;
      return [rollChestLoot(world.map, tile, world.loot)];
    },
    apply: (world, heroId, container, outcome, bag): SpaceApplied => {
      const hero = world.heroes[heroId];
      const chest = axialToOffset(container.at);
      const from = offsetToAxial(hero.coordinates);
      const tile = tileAt(world, chest)!;
      changeTokenState(
        'CROUPIER',
        world.map,
        tile,
        HexObjectFactory.create(tokenIdOn(world.map, tile)!, HEXOBJECT_KEYS.CHEST_OPEN, {
          container: emptiedContainer(outcome.container),
        }),
      );
      if (!outcome.nothing) {
        hero.coordinates = { ...chest };
        revealHeroSight(world.map, chest, world.inventory ?? { equip: {} });
      }
      const byKey = new Map(world.map.tiles.map((t) => [coordinateKey(t.coordinates), t]));
      const applied = applySpreadPlan(outcome.plan, bag, (placement) => {
        const target = byKey.get(coordinateKey(axialToOffset(placement.hex)));
        if (target) {
          placeToken(
            'CROUPIER',
            world.map,
            target,
            HexObjectFactory.create(
              world.map.mintTokenId(),
              placement.itemKey,
              withToken({ quantity: placement.amount }, placement.token),
            ),
          );
        }
        return { hex: placement.hex, itemKey: placement.itemKey, amount: placement.amount };
      });
      const toBag = withKey
        ? [...applied.toBag, { itemKey: HEXOBJECT_KEYS.DELVE_KEY, amount: 1 }]
        : applied.toBag;
      return { opened: { from, placed: applied.placed, toBag }, events: [] };
    },
    refusalEvents: (_world, heroId, target, reason: ChestRefusal | ContainerRefusal) => [
      rejectedLoot(heroId, reason),
      {
        type: 'HEX_ACTION_START_REJECTED',
        payload: {
          coordinates: target,
          actionType,
          message: CHEST_REFUSAL_MESSAGES[reason],
        },
      },
    ],
  };
}

export function openWorldChest(
  world: ChestWorld & SquadWorld,
  input: {
    heroId: string;
    coordinates: IHexCoordinates;
    actionType: EHexActionType;
    toolKey: string;
  },
  bag: IInventoryDraft,
  price?: ContainerPrice,
) {
  const { heroId, coordinates, actionType, toolKey } = input;
  const tile = tileAt(world, coordinates);
  const chest = tile ? tokenOn(world.map, tile) : null;
  const hasKey = chest?.container?.delveKey === true;
  const space = worldChestSpace(actionType, hasKey);
  if (!hasKey || !tile || !chest) return openInSpace(space, world, heroId, coordinates, bag, price);

  const hero = world.heroes[heroId];
  const container = space.containerAt(world, coordinates);
  if (!hero || !container) return openInSpace(space, world, heroId, coordinates, bag, price);
  const access = accessRefusal({
    actorAt: offsetToAxial(hero.coordinates),
    standing: space.standsOnContainer(world, heroId),
    container,
  });
  if (access)
    return { ok: false as const, events: space.refusalEvents(world, heroId, coordinates, access) };
  if (!tile.isRevealed || toolKey !== HEXOBJECT_KEYS.HAND || world.engagement || world.battle)
    return {
      ok: false as const,
      events: [
        {
          type: 'HEX_ACTION_START_REJECTED',
          payload: { coordinates, actionType, message: 'This cannot be done here.' },
        },
      ],
    };
  const fight = applyEffectsCommand(world, {
    type: 'APPLY_EFFECTS',
    payload: { effects: [{ effectId: 'start-battle', target: coordinates, heroId }] },
  });
  if (fight.events.length) return { ok: true as const, events: fight.events };
  const trial = { current: bag.current, events: [] as IInventoryDraft['events'] };
  const mapId = world.loot?.sourceId;
  if (!mapId || !grantDelveKey(trial, mapId))
    return {
      ok: false as const,
      events: space.refusalEvents(world, heroId, coordinates, 'BAG_FULL'),
    };
  const opened = openInSpace(space, world, heroId, coordinates, trial, price);
  if (opened.ok) {
    bag.current = trial.current;
    bag.events.push(...trial.events);
  }
  return opened;
}
