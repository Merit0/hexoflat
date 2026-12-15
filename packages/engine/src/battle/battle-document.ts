import { z } from 'zod';
import { loadBattleBoard, type BattleBoardOptions } from '../world/battle-board-tokens';
import { boardFieldSchema } from '../boards/board-field';
import { battleBoardMapId } from './battle-field';
import {
  battleCreatureSchema,
  battleStateSchema,
  graveSchema,
  hexCoordinatesSchema,
  type BattleState,
} from './battle-state';
import {
  boardOfBattle,
  battleTokenCell,
  fieldOf,
  participantsOf,
  participantSnapshot,
  positionOf,
  attachGraveContainer,
  participantShields,
  setParticipantShields,
} from './participants';

const actorPlacement = z.strictObject({
  at: hexCoordinatesSchema,
  layer: z.enum(['ACTOR', 'TOP', 'COVERED']),
  state: battleCreatureSchema.omit({ pos: true }),
  shields: z.array(hexCoordinatesSchema).optional(),
  remains: graveSchema.omit({ hex: true, id: true }).optional(),
});

export const BATTLE_DOCUMENT_FORMAT = 'battle-field' as const;

const battleDocumentSchema = z.strictObject({
  format: z.literal(BATTLE_DOCUMENT_FORMAT),
  owner: z.literal('BATTLE'),
  boardId: z.string().min(1),
  sourceMapId: z.string().min(1),
  board: boardFieldSchema.extend({ actors: z.array(actorPlacement) }),
  state: z.record(z.string(), z.unknown()),
});

export type BattleDocument = z.infer<typeof battleDocumentSchema>;

export function battleDocumentOf(battle: BattleState, sourceMapId: string): BattleDocument {
  const { collect, ...state } = battle;
  const field = fieldOf(battle);
  const map = boardOfBattle(battle);
  const graves = new Map(collect?.graves.map((grave) => [grave.id, grave]));
  const actors = participantsOf(battle).map((participant): z.infer<typeof actorPlacement> => {
    const { pos: _, ...stats } = participantSnapshot(battle, participant);
    const grave = graves.get(participant.id);
    const at = positionOf(battle, participant);
    const layer = battleTokenCell(map, participant.id)?.layer;
    if (!layer) throw new Error(`PARTICIPANT_MISSING: ${participant.id}`);
    const shields = participantShields(battle, participant.id);
    const placed = { at, layer, state: stats, ...(shields.length ? { shields } : {}) };
    if (!grave) return placed;
    const { id: _graveId, hex: _graveHex, ...remains } = grave;
    return { ...placed, remains };
  });
  const { boardId } = battle;
  return {
    format: BATTLE_DOCUMENT_FORMAT,
    owner: 'BATTLE',
    boardId,
    sourceMapId,
    board: { ...field, actors },
    state: {
      ...state,
      boardId,
      ...(collect ? { collect: { items: collect.items, order: [...graves.keys()] } } : {}),
    },
  };
}

function collectedOf(document: BattleDocument): unknown {
  const collect = document.state.collect as { items?: unknown; order?: unknown } | undefined;
  if (!collect || !Array.isArray(collect.order)) return undefined;
  const graves = new Map(
    document.board.actors.flatMap(({ at, remains, state }) =>
      remains ? [[state.id, { ...remains, id: state.id, hex: at }]] : [],
    ),
  );
  return { items: collect.items, graves: collect.order.map((id: string) => graves.get(id)) };
}

export function battleOfDocument(
  raw: unknown,
  boardId: string,
  sourceMapId: string,
): { battle: BattleState; document: BattleDocument } | null {
  const parsed = battleDocumentSchema.safeParse(raw);
  if (!parsed.success) return null;
  const document = parsed.data;
  if (
    document.boardId !== boardId ||
    document.sourceMapId !== sourceMapId ||
    document.state.boardId !== boardId
  )
    return null;
  const collect = collectedOf(document);
  const decoded = battleStateSchema.safeParse({
    ...document.state,
    ...(collect ? { collect } : {}),
  });
  return decoded.success && battleBoardMapId(decoded.data.id) === boardId
    ? { battle: decoded.data, document }
    : null;
}

export function restoreBattleDocument(
  battle: BattleState,
  document: BattleDocument,
  options: BattleBoardOptions,
): void {
  const { actors, ...field } = document.board;
  loadBattleBoard(
    battle,
    field,
    actors.map(({ at, layer, state }) => ({ ...state, pos: at, layer })),
    {
      ...options,
      restoring: true,
    },
  );
  for (const { state, shields } of actors) {
    if (shields) setParticipantShields(battle, state.id, shields, true);
  }
  for (const grave of battle.collect?.graves ?? []) attachGraveContainer(battle, grave, true);
}
