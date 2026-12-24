export const ENABLED_TOOL_KINDS = ['hand'] as const;
export const HAND_SLOTS = ['weapon', 'shield'] as const;

type ToolKind = (typeof ENABLED_TOOL_KINDS)[number];
type HandSlot = (typeof HAND_SLOTS)[number];

export interface ActorTool {
  readonly id: string;
  readonly kind: ToolKind;
  readonly slot: HandSlot;
}

function toolIdOf(actorTokenId: string, kind: string, slot: HandSlot): string {
  return `${actorTokenId}:${kind}:${slot}`;
}

export function ownsToken(
  actorTokenId: string,
  { id, hexobjectKey }: { readonly id: string; readonly hexobjectKey: string },
): boolean {
  return HAND_SLOTS.some((slot) => id === toolIdOf(actorTokenId, hexobjectKey, slot));
}

export function toolsOf(actorTokenId: string, kinds: readonly ToolKind[]): readonly ActorTool[] {
  return HAND_SLOTS.flatMap((slot) =>
    kinds.map((kind) => ({ id: toolIdOf(actorTokenId, kind, slot), kind, slot })),
  );
}
