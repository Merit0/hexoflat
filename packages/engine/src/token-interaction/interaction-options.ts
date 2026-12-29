import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { getMeta } from '../content/content-accessors';
import { contentKey } from '../content/content-keys';
import type { THeroToolKey } from '../content/equipment.content';
import { getToolCapabilities } from '../game-resolvers/interactions-resolver';
import type { ActorTool } from '../tools/hero-tools';
import type { TokenAction } from '../enums/hex-action-type';
import { analyseInteraction } from './analyse-interaction';

export interface InteractionOption {
  readonly toolId: string;
  readonly action: TokenAction;
}

export type HandItems = Readonly<
  Record<ActorTool['slot'], { readonly id: string; readonly key: string } | null>
>;

interface SlotToken {
  readonly id: string;
  readonly kind: string;
}

export function slotTokensOf(tools: readonly ActorTool[], items: HandItems): readonly SlotToken[] {
  return tools.map(({ id, kind, slot }) => {
    const item = items[slot];
    return item ? { id: item.id, kind: item.key } : { id, kind };
  });
}

export function interactionOptions(
  targetKind: string,
  slotTokens: readonly SlotToken[],
): InteractionOption[] {
  const target = getMeta(contentKey(targetKind));
  return slotTokens.flatMap(({ id, kind }) =>
    analyseInteraction(
      { kind, capabilities: getToolCapabilities(contentKey(kind) as THeroToolKey) },
      target,
    ).map((action) => ({ toolId: id, action })),
  );
}

export interface TokenInteraction<A extends TokenAction = TokenAction> extends InteractionOption {
  readonly action: A;
  readonly targetId: string;
}

export interface ToolUse {
  readonly action: 'USE';
  readonly toolId: string;
  readonly at: IHexCoordinates;
}

export type Interaction = TokenInteraction | ToolUse;
