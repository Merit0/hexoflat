import { z } from 'zod';
import type { ApplyCommandResult, DomainEvent } from '../commands/types';
import type { SquadWorld } from '../squads/squad-actions';
import { coordinateKey } from '../utils/hex-utils';
import { EFFECTS, effectSchema, type TokenChange } from './registry';
import type HexMapModel from '../map/models/hex-map-model';
import { assertNever } from '../utils/assert-never';
import { croupierOf } from '../world/game-boards';

export const ApplyEffectsCommandSchema = z.strictObject({
  type: z.literal('APPLY_EFFECTS'),
  payload: z.strictObject({ effects: z.array(effectSchema) }),
});

export type ApplyEffectsCommand = z.infer<typeof ApplyEffectsCommandSchema>;

type EffectWorld = Pick<SquadWorld, 'map' | 'heroes' | 'engagement'>;

function applyTokenChange(map: HexMapModel, change: TokenChange): void {
  switch (change.kind) {
    case 'remove':
      croupierOf(map).removeToken(map, change.tokenId);
      return;
    case 'state':
      croupierOf(map).changeTokenState(map, change.token);
      return;
    default:
      assertNever(change);
  }
}

export function applyEffectsCommand<State extends EffectWorld>(
  state: State,
  command: ApplyEffectsCommand,
): ApplyCommandResult<State> {
  const { effects } = ApplyEffectsCommandSchema.parse(command).payload;
  const tiles = new Map(state.map.cells.map((tile) => [coordinateKey(tile.coordinates), tile]));
  const events: DomainEvent[] = [];
  for (const effect of effects) {
    const tile = tiles.get(coordinateKey(effect.target));
    if (!tile) continue;
    const change = EFFECTS[effect.effectId].run({ tile, world: state }, effect);
    if (!change) continue;
    for (const token of change.tokens ?? []) applyTokenChange(state.map, token);
    const { isRevealed, pendingAction } = change.cell ?? {};
    if (isRevealed !== undefined) tile.isRevealed = isRevealed;
    if (pendingAction !== undefined) tile.pendingAction = pendingAction;
    if (change.engagement) state.engagement = change.engagement;
    events.push(...change.events);
  }
  return { state, events };
}
