import { z } from 'zod';
import type { ApplyCommandResult, DomainEvent } from '../commands/types';
import type { SquadWorld } from '../squads/squad-actions';
import { coordinateKey } from '../utils/hex-utils';
import { EFFECTS, effectSchema } from './registry';
import { applyTokenChanges } from '../world/token-commands';

export const ApplyEffectsCommandSchema = z.strictObject({
  type: z.literal('APPLY_EFFECTS'),
  payload: z.strictObject({ effects: z.array(effectSchema) }),
});

export type ApplyEffectsCommand = z.infer<typeof ApplyEffectsCommandSchema>;

type EffectWorld = Pick<SquadWorld, 'map' | 'heroes' | 'battle' | 'engagement'>;

export function applyEffectsCommand<State extends EffectWorld>(
  state: State,
  command: ApplyEffectsCommand,
): ApplyCommandResult<State> {
  const { effects } = ApplyEffectsCommandSchema.parse(command).payload;
  const tiles = new Map(state.map.tiles.map((tile) => [coordinateKey(tile.coordinates), tile]));
  const events: DomainEvent[] = [];
  for (const effect of effects) {
    const tile = tiles.get(coordinateKey(effect.target));
    if (!tile) continue;
    const change = EFFECTS[effect.effectId].run({ tile, world: state }, effect);
    if (!change) continue;
    applyTokenChanges('CROUPIER', state.map, tile, change.tokens ?? []);
    const { isRevealed, pendingAction } = change.cell ?? {};
    if (isRevealed !== undefined) tile.isRevealed = isRevealed;
    if (pendingAction !== undefined) tile.pendingAction = pendingAction;
    if (change.engagement) state.engagement = change.engagement;
    events.push(...change.events);
  }
  return { state, events };
}
