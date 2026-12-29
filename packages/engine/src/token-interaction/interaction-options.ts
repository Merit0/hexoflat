import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { backOf, getMeta } from '../content/content-accessors';
import { contentKey } from '../content/content-keys';
import type { THeroToolKey } from '../content/equipment.content';
import { getToolCapabilities } from '../game-resolvers/interactions-resolver';
import { toolActionOf } from '../tokens/tool-action';
import type { ActorTool } from '../tools/hero-tools';
import { EHexActionType, type TokenAction } from '../enums/hex-action-type';
import { analyseInteraction } from './analyse-interaction';

export interface InteractionOption {
  readonly toolId: string;
  readonly action: TokenAction;
}

interface HandItem {
  readonly id: string;
  readonly key: string;
  readonly token?: { readonly durability?: number };
}

export type HandItems = Readonly<Record<ActorTool['slot'], HandItem | null>>;

interface SlotToken {
  readonly id: string;
  readonly kind: string;
  readonly broken?: boolean;
}

export function slotTokensOf(tools: readonly ActorTool[], items: HandItems): readonly SlotToken[] {
  return tools.map(({ id, kind, slot }) => {
    const item = items[slot];
    return item
      ? { id: item.id, kind: item.key, broken: item.token?.durability === 0 }
      : { id, kind };
  });
}

export function interactionOptions(
  targetKind: string,
  slotTokens: readonly SlotToken[],
): InteractionOption[] {
  const key = contentKey(targetKind);
  const target = { actions: getMeta(key).actions, hasBack: backOf(key) !== null };
  return slotTokens.flatMap(({ id, kind, broken }) =>
    analyseInteraction(
      {
        kind,
        capabilities: getToolCapabilities(contentKey(kind) as THeroToolKey),
        toolAction: broken ? null : toolActionOf(kind),
      },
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
export type BoardAction = Exclude<TokenAction, EHexActionType.ENTER>;

export function isBoardInteraction(
  interaction: Interaction,
): interaction is TokenInteraction<BoardAction> {
  return interaction.action !== EHexActionType.ENTER && interaction.action !== EHexActionType.USE;
}
