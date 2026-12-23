export const ENABLED_TOOL_KINDS = ['hand'] as const;

type HeroToolKind = (typeof ENABLED_TOOL_KINDS)[number];
export interface HeroTool {
  readonly id: string;
  readonly kind: HeroToolKind;
}

export function heroToolsOf(kinds: readonly HeroToolKind[]): readonly HeroTool[] {
  return kinds.map((kind) => ({ id: kind, kind }));
}
