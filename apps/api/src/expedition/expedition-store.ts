import { randomBytes } from 'node:crypto';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { expeditionBlobs, expeditionMembers, expeditions } from '../db/schema';
import type { Executor, Tx } from '../player/aggregate-store';

export const CLIENT_BLOB_KEYS = ['nav'] as const;
export const BLOB_KEY_PATTERN = new RegExp(`^(?:${CLIENT_BLOB_KEYS.join('|')})$`);
export const MAX_BLOB_BYTES = 3 * 1024 * 1024;

export type ExpeditionRefusal = 'BAD_KEY' | 'BAD_JSON' | 'BLOB_TOO_LARGE';

export class ExpeditionError extends Error {
  constructor(readonly code: ExpeditionRefusal) {
    super(code);
  }
}

export async function findActiveExpedition(exec: Executor, heroId: string): Promise<string | null> {
  const [existing] = await exec
    .select({ id: expeditionMembers.expeditionId })
    .from(expeditionMembers)
    .innerJoin(expeditions, eq(expeditions.id, expeditionMembers.expeditionId))
    .where(
      and(
        eq(expeditionMembers.heroId, heroId),
        isNull(expeditionMembers.leftAt),
        eq(expeditions.status, 'active'),
      ),
    )
    .limit(1);
  return existing?.id ?? null;
}

async function lockExpeditionCreation(tx: Tx, heroId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`expedition:${heroId}`}))`);
}

export async function ensureExpedition(db: Db, userId: string, heroId: string): Promise<string> {
  const existing = await findActiveExpedition(db, heroId);
  if (existing) return existing;

  return db.transaction(async (tx) => {
    await lockExpeditionCreation(tx, heroId);
    const again = await findActiveExpedition(tx, heroId);
    if (again) return again;
    const [created] = await tx
      .insert(expeditions)
      .values({ hostUserId: userId, kind: 'world', seed: randomBytes(16).toString('hex') })
      .returning({ id: expeditions.id });
    await tx
      .insert(expeditionMembers)
      .values({ expeditionId: created.id, heroId, controlledByUserId: userId });
    return created.id;
  });
}

export const SERVER_KEY_PATTERN = /^(?:srv-(?:index|quest|world:[0-9a-f-]{36})|battle:[\w:#.+-]+)$/;

export async function loadBlobs(
  db: Executor,
  expeditionId: string,
): Promise<Record<string, string>> {
  const rows = await db
    .select({ key: expeditionBlobs.key, data: expeditionBlobs.data })
    .from(expeditionBlobs)
    .where(eq(expeditionBlobs.expeditionId, expeditionId));
  return Object.fromEntries(
    rows.filter((row) => BLOB_KEY_PATTERN.test(row.key)).map((row) => [row.key, row.data]),
  );
}

export async function readServerDocument(
  exec: Executor,
  expeditionId: string,
  key: string,
): Promise<string | null> {
  if (!SERVER_KEY_PATTERN.test(key)) throw new ExpeditionError('BAD_KEY');
  const [row] = await exec
    .select({ data: expeditionBlobs.data })
    .from(expeditionBlobs)
    .where(and(eq(expeditionBlobs.expeditionId, expeditionId), eq(expeditionBlobs.key, key)))
    .limit(1);
  return row?.data ?? null;
}

export async function writeServerDocument(
  tx: Tx,
  expeditionId: string,
  key: string,
  data: string,
): Promise<void> {
  if (!SERVER_KEY_PATTERN.test(key)) throw new ExpeditionError('BAD_KEY');
  await tx
    .insert(expeditionBlobs)
    .values({ expeditionId, key, data })
    .onConflictDoUpdate({
      target: [expeditionBlobs.expeditionId, expeditionBlobs.key],
      set: { data, updatedAt: new Date().toISOString() },
    });
}

export async function deleteServerDocument(
  tx: Tx,
  expeditionId: string,
  key: string,
): Promise<void> {
  if (!SERVER_KEY_PATTERN.test(key)) throw new ExpeditionError('BAD_KEY');
  await tx
    .delete(expeditionBlobs)
    .where(and(eq(expeditionBlobs.expeditionId, expeditionId), eq(expeditionBlobs.key, key)));
}

export async function deleteServerDocuments(
  tx: Tx,
  expeditionId: string,
  keys: readonly string[],
): Promise<void> {
  if (keys.some((key) => !SERVER_KEY_PATTERN.test(key))) throw new ExpeditionError('BAD_KEY');
  if (keys.length === 0) return;
  await tx
    .delete(expeditionBlobs)
    .where(
      and(eq(expeditionBlobs.expeditionId, expeditionId), inArray(expeditionBlobs.key, [...keys])),
    );
}

export async function lockExpedition(tx: Tx, expeditionId: string): Promise<void> {
  await tx
    .select({ id: expeditions.id })
    .from(expeditions)
    .where(eq(expeditions.id, expeditionId))
    .for('update');
}

export async function expeditionSeed(exec: Executor, expeditionId: string): Promise<string> {
  const [row] = await exec
    .select({ seed: expeditions.seed })
    .from(expeditions)
    .where(eq(expeditions.id, expeditionId))
    .limit(1);
  if (!row) throw new Error(`No expedition ${expeditionId}`);
  return row.seed;
}

export function validatePut(put: Record<string, string>): void {
  for (const [key, data] of Object.entries(put)) {
    if (!BLOB_KEY_PATTERN.test(key)) throw new ExpeditionError('BAD_KEY');
    if (Buffer.byteLength(data) > MAX_BLOB_BYTES) throw new ExpeditionError('BLOB_TOO_LARGE');
    try {
      JSON.parse(data);
    } catch {
      throw new ExpeditionError('BAD_JSON');
    }
  }
}

export async function patchBlobs(
  db: Db,
  expeditionId: string,
  put: Record<string, string>,
  remove: readonly string[],
): Promise<number> {
  validatePut(put);
  if (remove.some((key) => !BLOB_KEY_PATTERN.test(key))) throw new ExpeditionError('BAD_KEY');
  return db.transaction(async (tx) => {
    const [locked] = await tx
      .select({ revision: expeditions.revision })
      .from(expeditions)
      .where(eq(expeditions.id, expeditionId))
      .for('update');
    for (const key of remove) {
      await tx
        .delete(expeditionBlobs)
        .where(and(eq(expeditionBlobs.expeditionId, expeditionId), eq(expeditionBlobs.key, key)));
    }
    for (const [key, data] of Object.entries(put)) {
      await tx
        .insert(expeditionBlobs)
        .values({ expeditionId, key, data })
        .onConflictDoUpdate({
          target: [expeditionBlobs.expeditionId, expeditionBlobs.key],
          set: { data, updatedAt: new Date().toISOString() },
        });
    }
    const revision = locked.revision + 1;
    await tx.update(expeditions).set({ revision }).where(eq(expeditions.id, expeditionId));
    return revision;
  });
}

export async function clearExpeditionBlobs(tx: Tx, heroId: string): Promise<void> {
  await lockExpeditionCreation(tx, heroId);
  const members = await tx
    .select({ id: expeditionMembers.expeditionId })
    .from(expeditionMembers)
    .where(eq(expeditionMembers.heroId, heroId))
    .orderBy(expeditionMembers.expeditionId);
  for (const { id } of members) {
    await lockExpedition(tx, id);
    await tx.delete(expeditionBlobs).where(eq(expeditionBlobs.expeditionId, id));
    await tx
      .update(expeditions)
      .set({ revision: sql`${expeditions.revision} + 1` })
      .where(eq(expeditions.id, id));
  }
}
