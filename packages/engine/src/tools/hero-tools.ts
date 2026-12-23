export const ENABLED_TOOL_KINDS = ['hand'] as const;

type ToolKind = (typeof ENABLED_TOOL_KINDS)[number];
export interface ActorTool {
  readonly id: string;
  readonly kind: ToolKind;
}

function toolIdOf(actorTokenId: string, kind: string): string {
  return `${actorTokenId}:${kind}`;
}

export function ownsToken(
  actorTokenId: string,
  { id, hexobjectKey }: { readonly id: string; readonly hexobjectKey: string },
): boolean {
  return id === toolIdOf(actorTokenId, hexobjectKey);
}

export function toolsOf(actorTokenId: string, kinds: readonly ToolKind[]): readonly ActorTool[] {
  return kinds.map((kind) => ({ id: toolIdOf(actorTokenId, kind), kind }));
}
