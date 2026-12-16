import { z } from 'zod';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import type { DomainEvent } from '../commands/types';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { Engagement } from '../squads/engagement';
import { planBattleRequest, type SquadWorld } from '../squads/squad-actions';
import { asSquad, placedSquads } from '../squads/squad-state';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { hexobjectKeySchema } from '../content/content-schema';
import { isSquadKey } from '../content/squad-keys';
import { isTerrainPassable } from '../boards/terrain';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { coveredOrTopTokenOn, type TokenChange, tokenIdOn, tokenOn } from '../world/token-commands';

interface EffectParameters {
  target: IHexCoordinates;
  heroId?: string;
  squad?: THexobjectKey;
}

interface EffectContext {
  tile: Readonly<HexTileModel>;
  world: Readonly<Pick<SquadWorld, 'battle' | 'engagement' | 'heroes' | 'map'>>;
}

type CellChange = Partial<Pick<HexTileModel, 'isRevealed' | 'pendingAction'>>;

interface BoardChange {
  tokens?: TokenChange[];
  cell?: CellChange;
}

interface EffectChange extends BoardChange {
  engagement?: Engagement;
  events?: DomainEvent[];
}

const target = z.strictObject({ columnIndex: z.number().int(), rowIndex: z.number().int() });

function targeted<const Id extends string>(id: Id) {
  return z.strictObject({ effectId: z.literal(id), target });
}

function defineEffect<const Id extends string, Schema extends z.ZodType<EffectParameters>>(
  id: Id,
  schema: Schema,
  tableRule: string,
  change: (context: EffectContext, effect: EffectParameters) => EffectChange | null,
) {
  return {
    id,
    schema,
    tableRule,
    run(context: EffectContext, effect: EffectParameters) {
      const result = change(context, effect);
      if (!result) return null;
      const events = result.events ?? [];
      return {
        ...result,
        events: [
          ...events,
          { type: 'EFFECT_APPLIED', payload: { effectId: id, target: effect.target } },
        ],
      };
    },
  };
}

export const EFFECTS = {
  'reveal-object': defineEffect(
    'reveal-object',
    targeted('reveal-object'),
    'Replace the cover, if any, with the object hidden on the marked hex.',
    ({ tile, world }) =>
      tokenIdOn(world.map, tile, 'COVERED') !== null
        ? {
            tokens: [
              { kind: 'remove', layer: 'TOP' },
              { kind: 'move', from: 'COVERED', to: 'TOP' },
            ],
            cell: { pendingAction: null },
          }
        : null,
  ),
  'remove-object': defineEffect(
    'remove-object',
    targeted('remove-object'),
    'Take the object and any cover off the marked hex.',
    ({ tile, world }) =>
      tokenIdOn(world.map, tile) !== null || tokenIdOn(world.map, tile, 'COVERED') !== null
        ? {
            tokens: [
              { kind: 'remove', layer: 'TOP' },
              { kind: 'remove', layer: 'COVERED' },
            ],
            cell: { pendingAction: null },
          }
        : null,
  ),
  'clear-fog': defineEffect(
    'clear-fog',
    targeted('clear-fog'),
    'Lift the fog from the marked hex.',
    ({ tile }) => (tile.isRevealed ? null : { cell: { isRevealed: true } }),
  ),
  'start-battle': defineEffect(
    'start-battle',
    targeted('start-battle').extend({
      heroId: z.string().min(1),
      squad: hexobjectKeySchema.refine(isSquadKey).optional(),
    }),
    'Set up a fight with the squad on the marked hex or all squads guarding its chest, placing the named squad there first if the effect names one.',
    ({ tile, world }, { heroId, squad: squadKey }) => {
      if (!heroId || world.battle || world.engagement) return null;
      const hero = Object.hasOwn(world.heroes, heroId) ? world.heroes[heroId] : undefined;
      if (!hero) return null;
      const chest = tokenOn(world.map, tile);
      if (!squadKey && chest?.hexobjectKey === HEXOBJECT_KEYS.CHEST && chest.container?.delveKey) {
        const [first, ...others] = placedSquads(world.map).filter(
          ({ squad }) => squad.creature.guards === chest.id,
        );
        return first ? planBattleRequest(world.heroes, [first, ...others], hero, true) : null;
      }
      const placed = asSquad(chest);
      if (!squadKey)
        return placed
          ? planBattleRequest(world.heroes, [{ tile, squad: placed }], hero, false)
          : null;
      if (
        tokenIdOn(world.map, tile) !== null ||
        tile.movementBlocked ||
        tile.resourceSpawner ||
        tile.exit ||
        !isTerrainPassable(tile.terrain) ||
        Object.values(world.heroes).some(
          ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(tile.coordinates),
        )
      )
        return null;
      const squad = asSquad(HexObjectFactory.create(world.map.mintTokenId(), squadKey));
      if (!squad) return null;
      return {
        ...planBattleRequest(world.heroes, [{ tile, squad }], hero, false),
        tokens: [{ kind: 'place', token: squad, layer: 'TOP' }],
        cell: { isRevealed: true },
      };
    },
  ),
  unlock: defineEffect(
    'unlock',
    targeted('unlock'),
    'Unlock the object on the marked hex, leaving its cover in place if it is hidden.',
    ({ tile, world }) => {
      const object = coveredOrTopTokenOn(world.map, tile);
      if (object?.groupType !== EHexobjectGroup.CONSTRUCTION || !object.construction.isLocked)
        return null;
      const unlocked = { ...object, construction: { ...object.construction, isLocked: false } };
      return {
        tokens: [
          {
            kind: 'state',
            token: unlocked,
            layer: tokenIdOn(world.map, tile, 'COVERED') === null ? 'TOP' : 'COVERED',
          },
        ],
      };
    },
  ),
};

export const effectSchema = z.discriminatedUnion('effectId', [
  EFFECTS['reveal-object'].schema,
  EFFECTS['remove-object'].schema,
  EFFECTS['clear-fog'].schema,
  EFFECTS['start-battle'].schema,
  EFFECTS.unlock.schema,
]);

export type Effect = z.infer<typeof effectSchema>;
