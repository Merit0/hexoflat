import { z } from 'zod';
import { cellKeySchema } from '../boards/cell-key';
import { isContentKey, TOKEN_UNKNOWN_KEY } from '../content/content-keys';
import type HexMapModel from '../map/models/hex-map-model';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { tokenStateDeltaIssues } from './token-state';

const tokenKindSchema = z.custom<THexobjectKey>(isContentKey, { message: TOKEN_UNKNOWN_KEY });
const DRAWN_IDENTITY = {
  id: z.string().min(1),
  hexobjectKey: tokenKindSchema,
  replaces: tokenKindSchema.optional(),
};

const removedSchema = z.strictObject({ change: z.literal('REMOVED'), ...DRAWN_IDENTITY });
const deferredSchema = z.strictObject({ change: z.literal('DEFERRED'), ...DRAWN_IDENTITY });
const changedSchema = z
  .strictObject({
    change: z.literal('CHANGED'),
    ...DRAWN_IDENTITY,
    at: cellKeySchema.optional(),
    state: z.record(z.string(), z.unknown()).optional(),
    cleared: z.array(z.string()).min(1).readonly().optional(),
  })
  .superRefine((change, ctx) => {
    const { hexobjectKey, at, state, cleared } = change;
    if (at === undefined && !Object.keys(state ?? {}).length && !cleared)
      ctx.addIssue({ code: 'custom', message: 'a changed token without a change' });
    for (const message of tokenStateDeltaIssues(hexobjectKey, change))
      ctx.addIssue({ code: 'custom', message });
  });

export type DrawnTokenChange =
  z.infer<typeof removedSchema> | z.infer<typeof deferredSchema> | z.infer<typeof changedSchema>;
export type DrawnTokenIdentity = Pick<DrawnTokenChange, 'id' | 'hexobjectKey' | 'replaces'>;

export function drawnIdentityKey({ id, hexobjectKey, replaces }: DrawnTokenIdentity): string {
  return JSON.stringify([id, hexobjectKey, replaces ?? null]);
}

export const drawnTokenChangesSchema = z
  .array(z.discriminatedUnion('change', [removedSchema, deferredSchema, changedSchema]))
  .superRefine((changes, ctx) => {
    const seen = new Set<string>();
    for (const change of changes) {
      const key = drawnIdentityKey(change);
      if (seen.has(key))
        ctx.addIssue({ code: 'custom', message: `two changes of drawn token ${change.id}` });
      seen.add(key);
    }
  });

interface DrawnTokenLedger<T> {
  changes: ReadonlyMap<string, DrawnTokenChange>;
  readonly laid: Map<string, T>;
}

export class DrawnTokenLedgers<T> {
  private readonly ledgers = new WeakMap<HexMapModel, DrawnTokenLedger<T>>();

  find(board: HexMapModel): DrawnTokenLedger<T> | null {
    return this.ledgers.get(board) ?? null;
  }

  of(board: HexMapModel): DrawnTokenLedger<T> {
    const ledger = this.find(board) ?? { changes: new Map(), laid: new Map() };
    this.ledgers.set(board, ledger);
    return ledger;
  }
}
