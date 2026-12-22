import { z } from 'zod';
import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import type { DomainEvent } from '../commands/types';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { Engagement } from '../squads/engagement';
import { type SquadWorld } from '../squads/squad-actions';
import { bottomTokenOn, concealedTokenOn, tokenOn } from '../world/token-commands';

interface EffectParameters {
  target: IHexCoordinates;
  heroId?: string;
}

interface EffectContext {
  tile: Readonly<HexTileModel>;
  world: Readonly<Pick<SquadWorld, 'engagement' | 'heroes' | 'map'>>;
}

type CellChange = Partial<Pick<HexTileModel, 'isRevealed' | 'pendingAction'>>;

export type TokenChange =
  { kind: 'remove'; tokenId: string } | { kind: 'state'; token: THexobject };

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

function removed(token: THexobject | null): TokenChange[] {
  return token ? [{ kind: 'remove', tokenId: token.id }] : [];
}

export const EFFECTS = {
  'reveal-object': defineEffect(
    'reveal-object',
    targeted('reveal-object'),
    'Replace the cover, if any, with the object hidden on the marked hex.',
    ({ tile, world }) => {
      const hidden = concealedTokenOn(world.map, tile);
      if (!hidden) return null;
      const { concealed: _, ...revealed } = hidden;
      return {
        tokens: [...removed(tokenOn(world.map, tile)), { kind: 'state', token: revealed }],
        cell: { pendingAction: null },
      };
    },
  ),
  'remove-object': defineEffect(
    'remove-object',
    targeted('remove-object'),
    'Take the object and any cover off the marked hex.',
    ({ tile, world }) => {
      const tokens = [tokenOn(world.map, tile), concealedTokenOn(world.map, tile)].flatMap(removed);
      return tokens.length ? { tokens, cell: { pendingAction: null } } : null;
    },
  ),
  'clear-fog': defineEffect(
    'clear-fog',
    targeted('clear-fog'),
    'Lift the fog from the marked hex.',
    ({ tile }) => (tile.isRevealed ? null : { cell: { isRevealed: true } }),
  ),
  unlock: defineEffect(
    'unlock',
    targeted('unlock'),
    'Unlock the object on the marked hex, leaving its cover in place if it is hidden.',
    ({ tile, world }) => {
      const object = bottomTokenOn(world.map, tile);
      if (object?.groupType !== EHexobjectGroup.CONSTRUCTION || !object.construction.isLocked)
        return null;
      const unlocked = { ...object, construction: { ...object.construction, isLocked: false } };
      return { tokens: [{ kind: 'state', token: unlocked }] };
    },
  ),
};

export const effectSchema = z.discriminatedUnion('effectId', [
  EFFECTS['reveal-object'].schema,
  EFFECTS['remove-object'].schema,
  EFFECTS['clear-fog'].schema,
  EFFECTS.unlock.schema,
]);

export type Effect = z.infer<typeof effectSchema>;
