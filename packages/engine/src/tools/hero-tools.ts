type ToolKind = 'hand';

export const ENABLED_TOOL_KINDS: readonly ToolKind[] = ['hand'];
export const HAND_SLOTS = ['weapon', 'shield'] as const;

type HandSlot = (typeof HAND_SLOTS)[number];

export interface ActorTool {
  readonly id: string;
  readonly kind: ToolKind;
  readonly slot: HandSlot;
}

function toolIdOf(actorTokenId: string, kind: string, slot: HandSlot): string {
  return `${actorTokenId}:${kind}:${slot}`;
}

export function isToolToken({
  id,
  hexobjectKey,
}: {
  readonly id: string;
  readonly hexobjectKey: string;
}): boolean {
  return HAND_SLOTS.some((slot) => id.endsWith(toolIdOf('', hexobjectKey, slot)));
}

export function toolsOf(actorTokenId: string, kinds: readonly ToolKind[]): readonly ActorTool[] {
  return HAND_SLOTS.flatMap((slot) =>
    kinds.map((kind) => ({ id: toolIdOf(actorTokenId, kind, slot), kind, slot })),
  );
}
