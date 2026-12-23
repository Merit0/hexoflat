import type { THexobject } from '../abstraction/hexobject-abstraction';
import { cellIndexOf, neighbourCells } from '../boards/board-queries';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { standsInRing, turnsInRing } from '../ring/ring';
import type { ActorTool } from '../tools/hero-tools';
import { croupierOf } from './game-boards';
import type { SavedStack } from './restore-placement';
import { tokenCellOf } from './token-commands';

export interface ToolActor {
  readonly tokenId: string;
  readonly tools: readonly ActorTool[];
}

export type ToolRefusal =
  | 'NO_POSITION'
  | 'TOOL_NOT_AVAILABLE'
  | 'TOOL_CELL_NOT_IN_RING'
  | 'TOOL_ALREADY_THERE'
  | 'TOOL_RING_EMPTY';

export class ToolPlacementRefusedError extends Error {
  override readonly name = 'ToolPlacementRefusedError';
  readonly code = 'TOOL_PLACEMENT_REFUSED';

  constructor(toolId: string, boardId: string) {
    super(`TOOL_PLACEMENT_REFUSED: tool ${toolId} on ${boardId}`);
  }
}

function ringPlacesOf(map: HexMapModel, { tokenId }: ToolActor): IHexCoordinates[] | null {
  const centre = tokenCellOf(map, tokenId);
  return (
    centre &&
    neighbourCells(cellIndexOf(map), centre.coordinates).map(({ coordinates }) => coordinates)
  );
}

export function toolInRingOf(map: HexMapModel, { tools }: Pick<ToolActor, 'tools'>): string | null {
  return tools.find(({ id }) => tokenCellOf(map, id) !== null)?.id ?? null;
}

export function placeActorTool(
  map: HexMapModel,
  actor: ToolActor,
  { toolId, cell }: { toolId: string; cell: IHexCoordinates },
): ToolRefusal | null {
  const places = ringPlacesOf(map, actor);
  if (!places) return 'NO_POSITION';
  const tool = actor.tools.find(({ id }) => id === toolId);
  if (!tool) return 'TOOL_NOT_AVAILABLE';
  if (!standsInRing(places, cell)) return 'TOOL_CELL_NOT_IN_RING';

  const croupier = croupierOf(map);
  const current = toolInRingOf(map, actor);
  const standing = tokenCellOf(map, toolId);
  if (standing && !turnsInRing(places, standing.coordinates, cell)) return 'TOOL_ALREADY_THERE';
  if (current !== null && !standing) croupier.removeToken(map, current);
  const placement = standing
    ? croupier.moveToken(map, toolId, cell)
    : croupier.placeToken(map, cell, HexObjectFactory.create(tool.id, tool.kind));
  if (placement.kind === 'REFUSED') throw new ToolPlacementRefusedError(toolId, map.id);
  return null;
}

export function returnActorTool(map: HexMapModel, actor: ToolActor): ToolRefusal | null {
  const current = toolInRingOf(map, actor);
  if (current === null) return 'TOOL_RING_EMPTY';
  croupierOf(map).removeToken(map, current);
  return null;
}

export function restoreActorTool(
  map: HexMapModel,
  actor: ToolActor,
  stacks: readonly SavedStack[],
): void {
  const places = ringPlacesOf(map, actor) ?? [];
  const isOwn = ({ id }: THexobject) => actor.tools.some((tool) => tool.id === id);
  const saved = stacks.find(({ at, tokens }) => tokens.some(isOwn) && standsInRing(places, at));
  if (!saved) return;
  const token = saved.tokens.find(isOwn)!;
  if (croupierOf(map).restoreToken(map, saved.at, token).kind === 'REFUSED')
    throw new ToolPlacementRefusedError(token.id, map.id);
}
