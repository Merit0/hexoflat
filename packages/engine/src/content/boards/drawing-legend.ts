import { BoardCatalogueError } from '../../boards/board-catalogue-error';
import { StaticBoardDrawingSchema, type StaticBoardDrawing } from './schemas';
import { TOKEN_UNKNOWN_KEY, isContentKey } from '../content-keys';

function unknownLegendKeys(drawing: StaticBoardDrawing): string[] {
  return Object.entries(drawing.legend)
    .filter(([, { hexobjectKey }]) => !isContentKey(hexobjectKey))
    .map(([letter, { hexobjectKey }]) => `letter "${letter}" is "${hexobjectKey}"`);
}

export function assertDrawingSchemas(drawings: readonly StaticBoardDrawing[]): void {
  for (const drawing of drawings) {
    const unknown = unknownLegendKeys(drawing);
    if (unknown.length > 0)
      throw new BoardCatalogueError(
        TOKEN_UNKNOWN_KEY,
        `static drawing "${drawing.id}" names no content token type: ${unknown.join(', ')}`,
      );
    const result = StaticBoardDrawingSchema.safeParse(drawing);
    if (result.success) continue;
    throw new BoardCatalogueError(
      'DRAWING_INVALID',
      `static drawing "${drawing.id}" failed content schema validation:\n${result.error.message}`,
    );
  }
}

export function legendLetterConflicts(drawings: readonly StaticBoardDrawing[]): string[] {
  const firstUse = new Map<string, { key: string; drawingId: string }>();
  const conflicts: string[] = [];
  for (const drawing of drawings) {
    for (const [letter, { hexobjectKey }] of Object.entries(drawing.legend)) {
      const known = firstUse.get(letter);
      if (!known) firstUse.set(letter, { key: hexobjectKey, drawingId: drawing.id });
      else if (known.key !== hexobjectKey)
        conflicts.push(
          `letter "${letter}" is "${known.key}" in "${known.drawingId}" and "${hexobjectKey}" in "${drawing.id}"`,
        );
    }
  }
  return conflicts;
}

export function legendLettersOutside(
  drawings: readonly StaticBoardDrawing[],
  drawingId: string,
): Map<string, string> {
  const letters = new Map<string, string>();
  for (const drawing of drawings) {
    if (drawing.id === drawingId) continue;
    for (const [letter, { hexobjectKey }] of Object.entries(drawing.legend))
      letters.set(letter, hexobjectKey);
  }
  return letters;
}

export function assertDrawingLegends(drawings: readonly StaticBoardDrawing[]): void {
  assertDrawingSchemas(drawings);
  const conflicts = legendLetterConflicts(drawings);
  if (conflicts.length > 0)
    throw new BoardCatalogueError('LEGEND_LETTER_CONFLICT', conflicts.join('\n'));
}
