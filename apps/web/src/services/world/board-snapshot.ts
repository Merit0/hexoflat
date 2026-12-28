import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import {
  clientWorldSnapshotSchema,
  type ClientTokenView,
  type ClientWorldSnapshot,
  type WorldReach,
} from '@hexoflat/engine/world/server-world';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import type { WorldCommandResult } from '@/services/inventory/world-command-result';
import { readonly, type DeepReadonly } from 'vue';

type Cell = DeepReadonly<ClientTokenView['coordinates']>;
export type ReachTree = ReadonlyMap<string, DeepReadonly<WorldReach[number]>>;
export type BoardSnapshot = DeepReadonly<Omit<ClientWorldSnapshot, 'reach'>> & {
  readonly reach: ReachTree;
};

export function heroTokenOn(
  board: Pick<BoardSnapshot, 'tokens'> | null,
): BoardSnapshot['tokens'][number] | null {
  return board?.tokens.find(({ kind }) => kind === HEXOBJECT_KEYS.HERO) ?? null;
}

export function heroCellOn(board: Pick<BoardSnapshot, 'tokens'> | null): Cell | null {
  return heroTokenOn(board)?.coordinates ?? null;
}

export class MissingHeroTokenError extends Error {
  readonly code = 'MISSING_HERO_TOKEN';

  constructor(boardId: string) {
    super(`Board ${boardId} has no hero token to move`);
    this.name = 'MissingHeroTokenError';
  }
}

export class InvalidReachError extends Error {
  constructor(
    cause: unknown,
    readonly code:
      'MISSING_REACH' | 'MISSING_HERO_POSITION' | 'INVALID_REACH_CHAIN' = 'INVALID_REACH_CHAIN',
  ) {
    super('Invalid client reach', { cause });
    this.name = 'InvalidReachError';
  }
}

export function reachTreeOf(reach: WorldReach, hero: Cell | null = null): ReachTree {
  if (reach.length && !hero)
    throw new InvalidReachError('Missing reach origin', 'MISSING_HERO_POSITION');
  const entries = new Map(reach.map((entry) => [coordinateKey(entry.at), entry]));
  if (entries.size !== reach.length) throw new InvalidReachError('Duplicate reach cell');
  const origin = hero ? coordinateKey(hero) : undefined;
  for (const { via, steps } of reach) {
    const key = coordinateKey(via);
    const parent = entries.get(key);
    if (steps > 1 && parent?.steps !== steps - 1)
      throw new InvalidReachError('Invalid reach parent');
    if (steps === 1 && (parent || key !== origin))
      throw new InvalidReachError('Invalid reach origin');
  }
  return readonly(entries);
}

export function pathOf(reach: ReachTree, target: Cell): Cell[] {
  const first = reach.get(coordinateKey(target));
  if (!first) return [];
  const path = [first.at];
  for (
    let entry: typeof first | undefined = first;
    entry;
    entry = reach.get(coordinateKey(entry.via))
  ) {
    path.push(entry.via);
  }
  return path;
}

export class InvalidBoardSnapshotError extends Error {
  readonly code = 'INVALID_BOARD_SNAPSHOT';

  constructor(cause: unknown) {
    super('Invalid client board snapshot', { cause });
    this.name = 'InvalidBoardSnapshotError';
  }
}

export function parseBoardSnapshot(input: unknown): BoardSnapshot {
  const result = clientWorldSnapshotSchema.safeParse(input);
  if (!result.success) throw new InvalidBoardSnapshotError(result.error);
  const { reach, ...board } = result.data;
  return readonly({ ...board, reach: reachTreeOf(reach, heroCellOn(board)) });
}

type BoardUpdate = Pick<
  WorldCommandResult,
  'hero' | 'revealed' | 'revealedTokens' | 'engagement' | 'cellOptions'
> & {
  reach: ReachTree;
};
export interface HeldBoardUpdate {
  place: { locationKey: string; mapId: string };
  heroCell: Cell | null;
  revealed: BoardUpdate['revealed'];
  revealedTokens?: BoardUpdate['revealedTokens'];
  cellOptions?: BoardUpdate['cellOptions'];
  reach: WorldReach;
}

function withRevealedTokens(
  board: BoardSnapshot,
  revealed: BoardUpdate['revealedTokens'],
): BoardSnapshot {
  if (!revealed?.length) return board;
  const ids = new Set(revealed.map(({ id }) => id));
  const held = board.tokens.filter(({ id }) => !ids.has(id));
  return { ...board, tokens: [...held, ...structuredClone(revealed)] };
}

function tokensAfter(board: BoardSnapshot, hero: BoardUpdate['hero']): BoardSnapshot['tokens'] {
  if (hero?.mapId !== board.boardId || hero.locationKey !== board.locationKey) return board.tokens;
  const token = heroTokenOn(board);
  const others = board.tokens.filter((held) => held !== token);
  if (!hero.coordinates) return others;
  if (!token) throw new MissingHeroTokenError(board.boardId);
  return [...others, { ...token, coordinates: { ...hero.coordinates } }];
}

export function updateBoardSnapshot(board: BoardSnapshot, result: BoardUpdate): BoardSnapshot {
  const { hero, reach } = result;
  if (!reach) throw new InvalidReachError('Missing reach in board update', 'MISSING_REACH');
  const revealed = new Map(
    result.revealed.map((cell) => [
      coordinateKey(cell.coordinates),
      { ...cell, coordinates: { ...cell.coordinates } },
    ]),
  );
  return readonly({
    ...board,
    ...(result.cellOptions ? { cellOptions: result.cellOptions } : {}),
    reach,
    cells: revealed.size
      ? board.cells.map((cell) => revealed.get(coordinateKey(cell.coordinates)) ?? cell)
      : board.cells,
    tokens: tokensAfter(withRevealedTokens(board, result.revealedTokens), hero),
    engagement:
      result.engagement === undefined ? board.engagement : structuredClone(result.engagement),
  });
}

export function applyHeldUpdate(board: BoardSnapshot, update: HeldBoardUpdate): BoardSnapshot {
  const { place, heroCell, revealed, revealedTokens, reach, cellOptions } = update;
  return updateBoardSnapshot(board, {
    hero: heroCell && { ...place, coordinates: { ...heroCell } },
    revealed,
    revealedTokens,
    cellOptions,
    reach: reachTreeOf(reach, heroCell ?? heroCellOn(board)),
  });
}
