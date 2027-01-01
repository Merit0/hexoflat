import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { backOf, getMeta } from '../content/content-accessors';
import { contentKey } from '../content/content-keys';
import type { THeroToolKey } from '../content/equipment.content';
import { getToolCapabilities } from '../game-resolvers/interactions-resolver';
import { toolActionOf } from '../tokens/tool-action';
import type { ActorTool } from '../tools/hero-tools';
import { EHexActionType, TOOL_ACTIONS, type TokenAction } from '../enums/hex-action-type';
import { objectActionDestination } from '../map/object-transition';
import { isCampLocation, type LocationKey } from '../registry/location-key';
import { transitionOriginRefusal } from '../world/resolve-transition';
import { analyseInteraction } from './analyse-interaction';

export interface InteractionOption {
  readonly toolId: string;
  readonly action: TokenAction;
}

interface HandItem {
  readonly id: string;
  readonly key: string;
}

export type HandItems = Readonly<Record<ActorTool['slot'], HandItem | null>>;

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

function isAllowedAt(action: TokenAction, locationKey: LocationKey): boolean {
  return !isCampLocation(locationKey) || !TOOL_ACTIONS.some((known) => known === action);
}

export function matchingInteractions(
  targetKind: string,
  slotTokens: readonly SlotToken[],
  locationKey: LocationKey,
): InteractionOption[] {
  const key = contentKey(targetKind);
  const target = { actions: getMeta(key).actions, hasBack: backOf(key) !== null };
  return slotTokens.flatMap(({ id, kind }) =>
    analyseInteraction(
      {
        kind,
        capabilities: getToolCapabilities(contentKey(kind) as THeroToolKey),
        toolAction: toolActionOf(kind),
      },
      target,
    )
      .filter((action) => isAllowedAt(action, locationKey))
      .map((action) => ({ toolId: id, action })),
  );
}

function isTransitionOpen(targetKind: string, locationKey: LocationKey): boolean {
  const gate = { hexobjectKey: contentKey(targetKind) };
  const destination = objectActionDestination(gate, EHexActionType.ENTER);
  const contract = destination?.type === 'WORLD' ? destination.transition : undefined;
  return !contract || transitionOriginRefusal(contract, locationKey) === null;
}

export function interactionOptions(
  targetKind: string,
  slotTokens: readonly SlotToken[],
  locationKey: LocationKey,
): InteractionOption[] {
  const options = matchingInteractions(targetKind, slotTokens, locationKey);
  return isTransitionOpen(targetKind, locationKey)
    ? options
    : options.filter(({ action }) => action !== EHexActionType.ENTER);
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
