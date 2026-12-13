import { randomBytes } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  AGGREGATES,
  AGGREGATE_KINDS,
  CONTENT_VERSION,
  readAggregate,
  type AggregateServerState,
  type AggregateStates,
  type TAggregateKind,
} from '@hexoflat/engine';
import { SaveDocumentInvalidError } from '@hexoflat/engine/world/save-document-error';
import { readDevDelveAccess } from '../common/dev-delve-access';
import type { Db } from '../db/db.module';
import { aggregateSnapshots, heroAggregates } from '../db/schema';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type Executor = Db | Tx;

export const SNAPSHOT_EVERY_REVISIONS = 50;

export interface LoadedAggregate<K extends TAggregateKind = TAggregateKind> {
  kind: K;
  revision: number;
  state: AggregateStates[K];
  serverState: AggregateServerState;
}

export type LoadedAggregates = { [K in TAggregateKind]?: LoadedAggregate<K> };

function newRngSeed(): string {
  return randomBytes(16).toString('hex');
}

export async function createInitialAggregates(exec: Executor, heroId: string): Promise<void> {
  const rows = AGGREGATE_KINDS.map((kind) => ({
    heroId,
    kind,
    revision: 0,
    schemaVersion: AGGREGATES[kind].schemaVersion,
    contentVersion: String(CONTENT_VERSION),
    state: AGGREGATES[kind].createInitial({ heroId }),
    serverState: kind === 'progress' ? { rngSeed: newRngSeed() } : {},
  }));
  await exec.insert(heroAggregates).values(rows).onConflictDoNothing();
}

const rngSeedSchema = z.string().min(1);
const serverStateSchema = z.object({ rngSeed: rngSeedSchema.optional() });

function serverStateOf(raw: unknown): AggregateServerState {
  const parsed = serverStateSchema.safeParse(raw ?? {});
  return parsed.success && parsed.data.rngSeed ? { rngSeed: parsed.data.rngSeed } : {};
}

function loadOne<K extends TAggregateKind>(
  kind: K,
  row: typeof heroAggregates.$inferSelect,
): LoadedAggregate<K> {
  const state = readAggregate(kind, row.schemaVersion, row.state);
  const serverState = serverStateOf(row.serverState);
  if (kind === 'progress' && !serverState.rngSeed)
    throw new SaveDocumentInvalidError('progress.serverState.rngSeed');
  if (kind === 'inventory') (state as AggregateStates['inventory']).revision = row.revision;
  return { kind, revision: row.revision, state, serverState };
}

function toLoaded(rows: readonly (typeof heroAggregates.$inferSelect)[]): LoadedAggregates {
  const loaded: LoadedAggregates = {};
  for (const row of rows) {
    const kind = row.kind as TAggregateKind;
    if (!(kind in AGGREGATES)) continue;
    Object.assign(loaded, { [kind]: loadOne(kind, row) });
  }
  return loaded;
}

function lockOrder() {
  return sql`case ${heroAggregates.kind} when 'progress' then 0 when 'inventory' then 1 else 2 end`;
}

export async function loadAggregatesForUpdate(
  tx: Tx,
  heroId: string,
  kinds: readonly TAggregateKind[],
): Promise<LoadedAggregates> {
  const rows = await tx
    .select()
    .from(heroAggregates)
    .where(and(eq(heroAggregates.heroId, heroId), inArray(heroAggregates.kind, [...kinds])))
    .orderBy(lockOrder())
    .for('update');
  return toLoaded(rows);
}

export async function resetAggregates(tx: Tx, heroId: string) {
  await createInitialAggregates(tx, heroId);
  const rows = await tx
    .select({
      kind: heroAggregates.kind,
      revision: heroAggregates.revision,
      rngSeed: sql<unknown>`${heroAggregates.serverState}->'rngSeed'`,
      inventory: sql<unknown>`case when ${heroAggregates.kind} = 'inventory'
        and ${heroAggregates.schemaVersion} = ${AGGREGATES.inventory.schemaVersion}
        then ${heroAggregates.state} end`,
    })
    .from(heroAggregates)
    .where(
      and(eq(heroAggregates.heroId, heroId), inArray(heroAggregates.kind, [...AGGREGATE_KINDS])),
    )
    .orderBy(lockOrder())
    .for('update');
  const inventory = rows.find((row) => row.kind === 'inventory');
  const progress = rows.find((row) => row.kind === 'progress');
  if (!inventory || !progress) throw new Error(`Hero ${heroId} is missing aggregates`);

  const fresh = AGGREGATES.inventory.createInitial({ heroId });
  const previous = AGGREGATES.inventory.schema.safeParse(inventory.inventory);
  const seed = rngSeedSchema.safeParse(progress.rngSeed);
  const revision = await saveAggregate(tx, heroId, 'inventory', inventory.revision, {
    ...fresh,
    revision: inventory.revision + 1,
  });
  await saveAggregate(
    tx,
    heroId,
    'progress',
    progress.revision,
    AGGREGATES.progress.createInitial({ heroId }),
    { rngSeed: seed.success ? seed.data : newRngSeed() },
  );
  return {
    revision,
    previousInventory: previous.success
      ? { ...previous.data, revision: inventory.revision }
      : undefined,
    fresh,
  };
}

export async function loadAggregates(
  exec: Executor,
  heroId: string,
  kinds: readonly TAggregateKind[] = AGGREGATE_KINDS,
): Promise<LoadedAggregates> {
  const rows = await exec
    .select()
    .from(heroAggregates)
    .where(and(eq(heroAggregates.heroId, heroId), inArray(heroAggregates.kind, [...kinds])))
    .orderBy(asc(heroAggregates.kind));
  return toLoaded(rows);
}

export class RevisionConflictError extends Error {
  constructor(readonly kind: TAggregateKind) {
    super(`Revision conflict on ${kind}`);
  }
}

export async function saveAggregate<K extends TAggregateKind>(
  tx: Tx,
  heroId: string,
  kind: K,
  expectedRevision: number,
  state: AggregateStates[K],
  serverState?: AggregateServerState,
): Promise<number> {
  const revision = expectedRevision + 1;
  const updated = await tx
    .update(heroAggregates)
    .set({
      state,
      serverState,
      revision,
      schemaVersion: AGGREGATES[kind].schemaVersion,
      contentVersion: String(CONTENT_VERSION),
      updatedAt: new Date().toISOString(),
    })
    .where(
      and(
        eq(heroAggregates.heroId, heroId),
        eq(heroAggregates.kind, kind),
        eq(heroAggregates.revision, expectedRevision),
      ),
    )
    .returning({ revision: heroAggregates.revision });
  if (updated.length === 0) throw new RevisionConflictError(kind);
  if (revision % SNAPSHOT_EVERY_REVISIONS === 0) {
    await tx.insert(aggregateSnapshots).values({
      heroId,
      kind,
      revision,
      schemaVersion: AGGREGATES[kind].schemaVersion,
      state,
      reason: 'periodic',
    });
  }
  return revision;
}

export function projectAggregate<K extends TAggregateKind>(
  loaded: LoadedAggregate<K>,
): { revision: number; state: unknown } {
  const kind = kindOf(loaded);
  const definition: {
    project(state: AggregateStates[K], server: AggregateServerState, now: number): unknown;
  } = AGGREGATES[kind];
  const serverState =
    kind === 'progress'
      ? { ...loaded.serverState, delveAccess: readDevDelveAccess() }
      : loaded.serverState;
  return {
    revision: loaded.revision,
    state: definition.project(loaded.state, serverState, Date.now()),
  };
}

function kindOf<K extends TAggregateKind>(loaded: LoadedAggregate<K>): K {
  return loaded.kind;
}
