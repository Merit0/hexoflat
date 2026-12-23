export const ENABLED_TOOL_KINDS = ['hand'] as const;

type ToolKind = (typeof ENABLED_TOOL_KINDS)[number];
export interface ActorTool {
  readonly id: string;
  readonly kind: ToolKind;
}

export function toolsOf(actorTokenId: string, kinds: readonly ToolKind[]): readonly ActorTool[] {
  return kinds.map((kind) => ({ id: `${actorTokenId}:${kind}`, kind }));
}
