import { assertNever } from '../utils/assert-never';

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

export function keepsFogFromPlayer(descriptor: BoardDescriptor | null | undefined): boolean {
  if (!descriptor) return false;
  switch (descriptor.kind) {
    case 'STATIC':
    case 'RECIPE':
      return true;
    default:
      return assertNever(descriptor);
  }
}
