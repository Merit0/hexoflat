export interface StaticBoardDescriptor {
  kind: 'STATIC';
  id: string;
  drawingHash?: string;
}

export interface RecipeBoardDescriptor {
  kind: 'RECIPE';
  recipeId: string;
  version: number;
  seed: string;
  params: Record<string, unknown>;
  attempt: number;
}

export type BoardDescriptor = StaticBoardDescriptor | RecipeBoardDescriptor;
