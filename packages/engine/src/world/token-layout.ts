import type { THexobject } from '../abstraction/hexobject-abstraction';
import { BoardDocumentError } from '../boards/board-document';
import { parseBoardRows } from '../boards/board-rows';
import { contentKey } from '../content/content-keys';
import type { LegendEntry } from '../content/boards/schemas';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { transitionContractOf } from '../map/transition-contract-of';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { locationRow, type LocationKey } from '../registry/location-key';
import { coordinateKey, parseCoordinateKey } from '../utils/hex-utils';
import { actorMayStandOn } from './actor-stand';
import { requireArrival } from './board-arrival';
import { arrivalCellAt } from './cell-entry';
import {
  drawnIdentityKey,
  DrawnTokenLedgers,
  drawnTokenChangesSchema,
  type DrawnTokenChange,
  type DrawnTokenIdentity,
} from './drawn-token-changes';
import { DRAWN_TOKEN_KINDS } from './enabled-token-kinds';
import { croupierOf } from './game-boards';
import { isHeroToken } from './hero-presence';
import type { SavedStack } from './restore-placement';
import { SaveDocumentInvalidError } from './save-document-error';
import type { ServerWorld } from './server-world';
import { boardCellsWithTokens, tokenCellOf, tokenOnBoard } from './token-commands';
import { drawnTokenIds, isDrawnTokenIdOf } from './token-ids';
import { TokenStateRefusedError, tokenStateDelta, withTokenStateDelta } from './token-mutation';
import { TokenRegistry } from './token-registry';
import { fitsItsCell } from './token-stack';

const DRAWN_TOKEN_CHOICES = ['DRAWN', 'REPLACEMENT'] as const;
export type DrawnTokenChoice = (typeof DRAWN_TOKEN_CHOICES)[number];

export interface AuthoredDrawing {
  readonly rows: readonly string[];
  readonly legend: Readonly<Record<string, LegendEntry>>;
}

interface DrawnToken {
  readonly at: IHexCoordinates;
  readonly drawnKind: THexobjectKey;
  readonly token: THexobject;
  readonly replaces?: THexobjectKey;
}

interface EffectiveToken {
  readonly drawn: DrawnToken;
  readonly at: IHexCoordinates;
  readonly token: THexobject;
  readonly isSavedProgress: boolean;
}

interface AdmittedToken extends EffectiveToken {
  readonly above: readonly THexobject[];
}

interface EffectiveLayout {
  readonly admitted: readonly AdmittedToken[];
  readonly deferred: readonly DrawnToken[];
}

type HeldTokens = (at: IHexCoordinates) => readonly THexobject[];

interface DrawnBoard {
  readonly map: HexMapModel;
  readonly locationKey: LocationKey;
}

const ledgers = new DrawnTokenLedgers<DrawnToken>();

function identityOf({ token, replaces }: DrawnToken): DrawnTokenIdentity {
  const { id, hexobjectKey } = token;
  return { id, hexobjectKey, ...(replaces ? { replaces } : {}) };
}

function chosenToken(id: string, entry: LegendEntry, choice: DrawnTokenChoice): THexobject {
  const { hexobjectKey, overrides, replacement } = entry;
  if (choice === 'REPLACEMENT' && replacement)
    return HexObjectFactory.create(id, contentKey(replacement));
  return HexObjectFactory.create(id, contentKey(hexobjectKey), overrides);
}

export function layoutOfDrawing(
  { rows, legend }: AuthoredDrawing,
  boardId: string,
  choice: DrawnTokenChoice,
): DrawnToken[] {
  return parseBoardRows(rows).flatMap((symbols, rowIndex) =>
    symbols.flatMap((symbol, columnIndex) => {
      const entry = legend[symbol];
      if (!entry || entry.hexobjectKey === HEXOBJECT_KEYS.HERO) return [];
      const at = { columnIndex, rowIndex };
      const drawnKind = contentKey(entry.hexobjectKey);
      const isReplacement = choice === 'REPLACEMENT' && !!entry.replacement;
      return drawnTokenIds(boardId, at, entry.instances).map((id) => ({
        at,
        drawnKind,
        token: chosenToken(id, entry, choice),
        ...(isReplacement ? { replaces: drawnKind } : {}),
      }));
    }),
  );
}

function tokenLayoutOf({ map, locationKey }: DrawnBoard, choice: DrawnTokenChoice): DrawnToken[] {
  const { drawing } = locationRow(locationKey);
  return drawing ? layoutOfDrawing(drawing, map.id, choice) : [];
}

function tokensToLay(board: DrawnBoard, choice: DrawnTokenChoice): DrawnToken[] {
  return tokenLayoutOf(board, choice).filter(({ drawnKind }) => DRAWN_TOKEN_KINDS.has(drawnKind));
}

const isGate = ({ token }: DrawnToken) => transitionContractOf(token) !== null;

const withoutHero = (tokens: readonly THexobject[]) =>
  tokens.filter((token) => !isHeroToken(token));

function effectiveTokens({ map }: DrawnBoard, drawnTokens: readonly DrawnToken[]) {
  const ledger = ledgers.find(map);
  return drawnTokens.flatMap((drawn): EffectiveToken[] => {
    if (ledger?.laid.has(drawn.token.id)) return [];
    const change = ledger?.changes.get(drawnIdentityKey(identityOf(drawn)));
    const isWaitingGate = change?.change === 'DEFERRED' && isGate(drawn);
    if (!change || isWaitingGate)
      return [{ drawn, at: drawn.at, token: { ...drawn.token }, isSavedProgress: false }];
    if (change.change !== 'CHANGED') return [];
    const at = change.at === undefined ? drawn.at : parseCoordinateKey(change.at);
    return [{ drawn, at, token: withTokenStateDelta(drawn.token, change), isSavedProgress: true }];
  });
}

function effectiveLayout(
  board: DrawnBoard,
  choice: DrawnTokenChoice,
  heldAt: HeldTokens,
): EffectiveLayout {
  const drawnTokens = tokensToLay(board, choice);
  const drawnOrder = new Map(drawnTokens.map(({ token }, index) => [token.id, index]));
  const orderOf = ({ id }: THexobject) => drawnOrder.get(id) ?? Infinity;
  const tokens = effectiveTokens(board, drawnTokens);
  const cells = new Map<string, readonly THexobject[]>();
  const admitted: AdmittedToken[] = [];
  const deferred: DrawnToken[] = [];
  for (const wanted of [
    ...tokens.filter(({ isSavedProgress }) => isSavedProgress),
    ...tokens.filter(({ isSavedProgress }) => !isSavedProgress),
  ]) {
    const { at, token, drawn, isSavedProgress } = wanted;
    const key = coordinateKey(at);
    const occupants = cells.get(key) ?? heldAt(at);
    const held = isGate(drawn) ? occupants : withoutHero(occupants);
    const isAbove = (other: THexobject) =>
      other.concealed === token.concealed
        ? orderOf(other) > orderOf(token)
        : token.concealed === true;
    const above = held.filter(isAbove);
    const cell = [...held.filter((other) => !isAbove(other)), token, ...above];
    if (!isSavedProgress && !fitsItsCell(cell, token)) {
      deferred.push(drawn);
      continue;
    }
    cells.set(key, cell);
    admitted.push({ ...wanted, above });
  }
  return { admitted, deferred };
}

export function cellsBlockedByDrawing(
  board: DrawnBoard,
  saved: readonly SavedStack[],
): ReadonlySet<string> {
  const held = new Map(saved.map(({ at, tokens }) => [coordinateKey(at), tokens]));
  const heldAt: HeldTokens = (at) => held.get(coordinateKey(at)) ?? [];
  return new Set(
    DRAWN_TOKEN_CHOICES.flatMap((choice) => effectiveLayout(board, choice, heldAt).admitted)
      .filter(({ token }) => !actorMayStandOn(token, 'PLAYER'))
      .map(({ at }) => coordinateKey(at)),
  );
}

function assertAcceptedState({ token }: DrawnToken, change: DrawnTokenChange): void {
  if (change.change !== 'CHANGED') return;
  try {
    withTokenStateDelta(token, change);
  } catch (error) {
    if (error instanceof TokenStateRefusedError) throw new BoardDocumentError(error.message);
    throw error;
  }
}

function withoutLostMove(
  { map }: DrawnBoard,
  change: DrawnTokenChange,
  onObsolete: (reason: string) => void,
): DrawnTokenChange[] {
  if (change.change !== 'CHANGED' || change.at === undefined) return [change];
  if (map.tileAt(parseCoordinateKey(change.at))) return [change];
  onObsolete(`move of drawn token ${change.id} to cell ${change.at}: not drawn`);
  const kept = { ...change };
  delete kept.at;
  return kept.state || kept.cleared ? [kept] : [];
}

export function refuseSavedDrawnIds({ id }: HexMapModel, stacks: readonly SavedStack[]): void {
  const taken = stacks.flatMap(({ tokens }) => tokens).find((t) => isDrawnTokenIdOf(id, t.id));
  if (taken) throw new BoardDocumentError(`saved token ${taken.id} has the id of a drawn token`);
}

interface DrawingComparison {
  readonly drawingChanged: boolean;
  readonly onObsolete: (reason: string) => void;
}

export function adoptDrawnChanges(
  board: DrawnBoard,
  saved: readonly DrawnTokenChange[],
  { drawingChanged, onObsolete }: DrawingComparison,
): void {
  const { map } = board;
  const changes = drawnTokenChangesSchema.parse(saved);
  const foreign = changes.find(({ id }) => !isDrawnTokenIdOf(map.id, id));
  if (foreign)
    throw new BoardDocumentError(`drawn token ${foreign.id} belongs to no cell of board ${map.id}`);
  const drawn = new Map(
    DRAWN_TOKEN_CHOICES.flatMap((choice) => tokenLayoutOf(board, choice)).map((token) => [
      drawnIdentityKey(identityOf(token)),
      token,
    ]),
  );
  const kept = changes.flatMap((change) => {
    const token = drawn.get(drawnIdentityKey(change));
    if (!token) {
      onObsolete(`change of drawn token ${change.id} (${change.hexobjectKey}): not drawn`);
      return [];
    }
    if (change.change === 'DEFERRED' && drawingChanged) return [];
    assertAcceptedState(token, change);
    return withoutLostMove(board, change, onObsolete);
  });
  ledgers.of(map).changes = new Map(kept.map((change) => [drawnIdentityKey(change), change]));
}

function deferralOf(drawn: DrawnToken): [string, DrawnTokenChange] {
  const identity = identityOf(drawn);
  return [drawnIdentityKey(identity), { change: 'DEFERRED', ...identity }];
}

function layTokens(world: ServerWorld, choice: DrawnTokenChoice): void {
  const { map } = world;
  const croupier = croupierOf(map);
  const registry = TokenRegistry.required(map);
  const ledger = ledgers.of(map);
  const heldAt: HeldTokens = (at) => registry.stackAt(map, at);
  const layouts = {
    DRAWN: effectiveLayout(world, 'DRAWN', heldAt),
    REPLACEMENT: effectiveLayout(world, 'REPLACEMENT', heldAt),
  };
  const deferred = [...layouts.DRAWN.deferred, ...layouts.REPLACEMENT.deferred];
  for (const { at, drawn, token, above } of layouts[choice].admitted) {
    const placement = croupier.restoreToken(map, at, token, above);
    if (placement.kind === 'PLACED') ledger.laid.set(token.id, drawn);
    if (!('code' in placement)) continue;
    if (placement.code === 'TOKEN_STATE_REFUSED')
      throw new TokenStateRefusedError(token.id, placement.reasons);
    if (placement.code === 'TOKEN_CELL_TAKEN')
      throw new SaveDocumentInvalidError(
        map.id,
        new Error(`drawn token ${token.id} finds its cell taken`),
      );
  }
  if (deferred.length) ledger.changes = new Map([...ledger.changes, ...deferred.map(deferralOf)]);
}

export function withTokensLaidOut(world: ServerWorld, choice: DrawnTokenChoice): ServerWorld {
  layTokens(world, choice);
  const { map, returnHex } = world;
  if (returnHex)
    world.returnHex = requireArrival(
      arrivalCellAt(boardCellsWithTokens(map), returnHex),
      'BOARD_ENTRY',
      world,
    );
  return world;
}

export function stacksToSave(board: DrawnBoard): SavedStack[] {
  const { map } = board;
  const drawn = new Set(tokenLayoutOf(board, 'DRAWN').map(({ token }) => token.id));
  return [...TokenRegistry.required(map).stacksOn(map)]
    .map(([key, stack]) => ({
      at: parseCoordinateKey(key),
      tokens: stack.filter(({ id }) => !drawn.has(id)),
    }))
    .filter(({ tokens }) => tokens.length > 0);
}

function changeOf(map: HexMapModel, drawn: DrawnToken): DrawnTokenChange | null {
  const identity = identityOf(drawn);
  const live = tokenOnBoard(map, identity.id);
  if (!live) return { change: 'REMOVED', ...identity };
  if (live.hexobjectKey !== identity.hexobjectKey)
    throw new Error(`TOKEN_ID_TAKEN: ${live.hexobjectKey} holds the id of drawn ${identity.id}`);
  const at = coordinateKey(tokenCellOf(map, identity.id)!.coordinates);
  const moved = at === coordinateKey(drawn.at) ? {} : { at };
  const delta = { ...moved, ...tokenStateDelta(drawn.token, live) };
  return Object.keys(delta).length ? { change: 'CHANGED', ...identity, ...delta } : null;
}

export function drawnChangesToSave(map: HexMapModel): DrawnTokenChange[] | null {
  const ledger = ledgers.find(map);
  if (!ledger) return null;
  const changes = new Map(ledger.changes);
  for (const drawn of ledger.laid.values()) {
    const key = drawnIdentityKey(identityOf(drawn));
    const change = changeOf(map, drawn);
    if (change) changes.set(key, change);
    else changes.delete(key);
  }
  return [...changes]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, change]) => structuredClone(change));
}
