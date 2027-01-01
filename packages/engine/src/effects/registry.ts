import { z } from 'zod';
import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import type { DomainEvent } from '../commands/types';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { Engagement } from '../squads/engagement';
import { type SquadWorld } from '../squads/squad-actions';
import { bottomTokenOn, concealedTokenOn, tokenOn, visibleTokensOn } from '../world/token-commands';

interface EffectParameters {
  target: IHexCoordinates;
  heroId?: string;
}

interface EffectContext {
  tile: Readonly<HexTileModel>;
  world: Readonly<Pick<SquadWorld, 'engagement' | 'heroes' | 'map'>>;
}

export type TokenChange =
  { kind: 'remove'; tokenId: string } | { kind: 'state'; tokenId: string; token: THexobject };

interface EffectChange {
  tokens?: TokenChange[];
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

function reachableHidden(map: SquadWorld['map'], tile: HexTileModel): THexobject | null {
  return visibleTokensOn(map, tile).length > 1 ? null : concealedTokenOn(map, tile);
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
      const hidden = reachableHidden(world.map, tile);
      if (!hidden) return null;
      const { concealed: _, ...revealed } = hidden;
      return {
        tokens: [
          ...removed(tokenOn(world.map, tile)),
          { kind: 'state', tokenId: hidden.id, token: revealed },
        ],
      };
    },
  ),
  'remove-object': defineEffect(
    'remove-object',
    targeted('remove-object'),
    'Take the object and any cover off the marked hex.',
    ({ tile, world }) => {
      const tokens = [tokenOn(world.map, tile), reachableHidden(world.map, tile)].flatMap(removed);
      return tokens.length ? { tokens } : null;
    },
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
      return { tokens: [{ kind: 'state', tokenId: object.id, token: unlocked }] };
    },
  ),
};

export const effectSchema = z.discriminatedUnion('effectId', [
  EFFECTS['reveal-object'].schema,
  EFFECTS['remove-object'].schema,
  EFFECTS.unlock.schema,
]);

export type Effect = z.infer<typeof effectSchema>;
