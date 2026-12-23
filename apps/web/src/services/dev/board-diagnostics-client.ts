import { apiClient } from '@/api/client';
import type { projectBoardGeneration } from '@hexoflat/engine/board-setup/pipeline/generation-diagnostics';

export type BoardGenerationView = ReturnType<typeof projectBoardGeneration>;

type BoardDiagnosticsReply =
  | { mapId: string; status: 'AVAILABLE'; generation: BoardGenerationView }
  | { mapId: string; status: 'UNAVAILABLE' };

export function readBoardDiagnostics(mapId: string) {
  return apiClient.get<BoardDiagnosticsReply>(
    `/player/dev/board-diagnostics/${encodeURIComponent(mapId)}`,
  );
}
