import { z } from 'zod';
import {
  EHexCollision,
  EHexobjectGroup,
  type THexobject,
} from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { cellKeySchema } from '@hexoflat/engine/boards/cell-key';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { hexobjectKeySchema } from '@hexoflat/engine/content/content-schema';
import { GameBoards } from '@hexoflat/engine/world/game-boards';
import type { ServerWorld } from '@hexoflat/engine';
import { hydrateToken } from '@hexoflat/engine/world/hydrate-token';
import {
  parseSaveDocument,
  SaveDocumentInvalidError,
  SaveFormatUnsupportedError,
} from '@hexoflat/engine/world/save-document-error';
import type { SavedStack } from '@hexoflat/engine/world/restore-placement';
import { documentFormatOf } from '@hexoflat/engine/world/world-document-format';
import { readServerDocument, writeServerDocument } from '../expedition/expedition-store';
import type { Tx } from '../player/aggregate-store';

const croupierKey = 'srv-croupier';
const croupierFormat = 'croupier-v1';
const croupierDocument = z.strictObject({
  format: z.literal(croupierFormat),
  nextTokenSerial: z.number().int().min(1),
});
const placementKey = 'srv-placement';
const placementFormat = 'placement-v1';
const placedToken = z.looseObject({
  id: z.string().min(1),
  hexobjectKey: hexobjectKeySchema,
  groupType: z.enum(EHexobjectGroup),
  isInteractable: z.boolean(),
  collision: z.enum(EHexCollision),
  concealed: z.literal(true).optional(),
});
const placementDocument = z.strictObject({
  format: z.literal(placementFormat),
  boards: z.record(
    z.string().regex(/^[0-9a-f-]{36}$/),
    z.record(cellKeySchema, z.array(placedToken).min(1)),
  ),
});
type PlacementDocument = z.infer<typeof placementDocument>;

async function readPlacement(tx: Tx, expeditionId: string): Promise<PlacementDocument> {
  const raw = await readServerDocument(tx, expeditionId, placementKey);
  if (raw === null) return { format: placementFormat, boards: {} };
  const value = parseSaveDocument(raw, placementFormat);
  const format = documentFormatOf(value);
  if (format !== placementFormat) throw new SaveFormatUnsupportedError(format);
  const parsed = placementDocument.safeParse(value);
  if (!parsed.success) throw new SaveDocumentInvalidError(placementFormat, parsed.error);
  return parsed.data;
}

function writePlacement(tx: Tx, expeditionId: string, placement: PlacementDocument) {
  const stored = JSON.stringify(placementDocument.parse(placement));
  return writeServerDocument(tx, expeditionId, placementKey, stored);
}

type StoredToken = z.infer<typeof placedToken>;

function tokenOf(state: StoredToken): THexobject {
  let token: THexobject;
  try {
    token = hydrateToken(state as unknown as THexobject);
  } catch (error) {
    throw new SaveDocumentInvalidError(placementFormat, error);
  }
  if (token.groupType !== state.groupType) throw new SaveDocumentInvalidError(placementFormat);
  if (state.concealed) token.concealed = true;
  return token;
}

export async function readTokenSerial(tx: Tx, expeditionId: string): Promise<number> {
  const raw = await readServerDocument(tx, expeditionId, croupierKey);
  if (raw === null) return 1;
  const value = parseSaveDocument(raw, croupierFormat);
  const format = documentFormatOf(value);
  if (format !== croupierFormat) throw new SaveFormatUnsupportedError(format);
  const parsed = croupierDocument.safeParse(value);
  if (!parsed.success) throw new SaveDocumentInvalidError(croupierKey, parsed.error);
  return parsed.data.nextTokenSerial;
}

export function writeTokenSerial(tx: Tx, expeditionId: string, nextTokenSerial: number) {
  const stored = JSON.stringify({ format: croupierFormat, nextTokenSerial });
  return writeServerDocument(tx, expeditionId, croupierKey, stored);
}

export async function readSavedStacks(
  tx: Tx,
  expeditionId: string,
  mapId: string,
): Promise<SavedStack[]> {
  const { boards } = await readPlacement(tx, expeditionId);
  return Object.entries(boards[mapId] ?? {}).map(([key, stack]) => ({
    at: parseCoordinateKey(key),
    tokens: stack.map(tokenOf),
  }));
}

export async function writeSavedStacks(
  tx: Tx,
  expeditionId: string,
  { map }: Pick<ServerWorld, 'map'>,
): Promise<void> {
  const { tokens } = GameBoards.ofBoard(map);
  const stacks = Object.fromEntries(
    [...tokens.stacksOn(map)].map(([at, stack]) => [at, stack.map((token) => ({ ...token }))]),
  );
  const placement = await readPlacement(tx, expeditionId);
  const empty = !Object.keys(stacks).length;
  if (empty && !(map.id in placement.boards)) return;
  if (empty) delete placement.boards[map.id];
  else placement.boards[map.id] = stacks;
  await writePlacement(tx, expeditionId, placement);
}

export async function deleteSavedStacks(
  tx: Tx,
  expeditionId: string,
  mapIds: readonly string[],
): Promise<void> {
  const placement = await readPlacement(tx, expeditionId);
  const saved = mapIds.filter((mapId) => mapId in placement.boards);
  if (!saved.length) return;
  for (const mapId of saved) delete placement.boards[mapId];
  await writePlacement(tx, expeditionId, placement);
}
