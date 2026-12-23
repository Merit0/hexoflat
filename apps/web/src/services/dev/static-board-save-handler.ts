import { validateStaticBoardForSave } from '@hexoflat/engine/board-setup/validate-static-board-save';
import { STATIC_DRAWINGS, type StaticBoardDrawing } from '@hexoflat/engine/content/boards/index';
import { validateContent } from '@hexoflat/engine/content/validate-content';
import { serializeStaticBoardDrawing } from '@hexoflat/engine/board-setup/static-board-serializer';

const SAFE_ID_PATTERN = /^[a-z][a-z0-9-]*$/;

export interface StaticBoardSaveHandlerResult {
  status: number;
  body: { ok: boolean; reason?: string };
  fileName?: string;
  fileContent?: string;
}

function contentRefusal(drawing: StaticBoardDrawing): string | null {
  const others = STATIC_DRAWINGS.filter(({ id }) => id !== drawing.id);
  try {
    validateContent([...others, drawing]);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function handleStaticBoardSaveRequest(rawBody: string): StaticBoardSaveHandlerResult {
  let candidate: unknown;
  try {
    candidate = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { ok: false, reason: 'request body is not valid JSON' } };
  }

  const validated = validateStaticBoardForSave(candidate);
  if (!validated.ok) {
    return { status: 400, body: { ok: false, reason: validated.reason } };
  }

  if (!SAFE_ID_PATTERN.test(validated.drawing.id)) {
    return {
      status: 400,
      body: {
        ok: false,
        reason: `drawing id "${validated.drawing.id}" must be lowercase letters, digits and hyphens only`,
      },
    };
  }

  const refusal = contentRefusal(validated.drawing);
  if (refusal !== null) return { status: 400, body: { ok: false, reason: refusal } };

  return {
    status: 200,
    body: { ok: true },
    fileName: `${validated.drawing.id}.ts`,
    fileContent: serializeStaticBoardDrawing(validated.drawing),
  };
}
