import {
  BoardCatalogueError,
  type BoardCatalogueErrorCode,
} from '../../boards/board-catalogue-error';
import { parseBoardRows } from '../../boards/board-rows';
import type { EDimension } from '../../dimensions/dimensions';
import { EHexActionType } from '../../enums/hex-action-type';
import {
  DELVE_LOCATION,
  LOCATION_DIMENSIONS,
  isDelveLocation,
  isLocationKey,
  locationRow,
} from '../../registry/location-key';
import { transitionNamedBoard } from '../../map/transition-contract-of';
import { assertNever } from '../../utils/assert-never';
import { CONTENT } from '../content-map';
import { withTransitionOverrides, type TransitionContract } from '../transition-contract';
import { STATIC_DRAWINGS, type StaticBoardDrawing } from './index';

const ENTER: string = EHexActionType.ENTER;

type TransitionCode = Extract<BoardCatalogueErrorCode, `TRANSITION_${string}`>;

export interface TransitionFailure {
  code: TransitionCode;
  message: string;
}

interface Destination {
  type: string;
  transition?: TransitionContract;
}

export interface TransitionContentEntry {
  dimension: EDimension;
  enter?: Destination;
  actions?: Record<string, { destination?: Destination } | undefined>;
}

export type TransitionContent = Readonly<Record<string, TransitionContentEntry>>;

function fail(code: TransitionCode, message: string): TransitionFailure {
  return { code, message };
}

function worldDestinations(entry: TransitionContentEntry) {
  const fromActions = Object.entries(entry.actions ?? {}).flatMap(([action, config]) =>
    config?.destination?.type === 'WORLD'
      ? [{ action, contract: config.destination.transition }]
      : [],
  );
  const fromEnter =
    entry.enter?.type === 'WORLD' ? [{ action: ENTER, contract: entry.enter.transition }] : [];
  return [...fromEnter, ...fromActions];
}

function typeContract(content: TransitionContent, key: string): TransitionContract | null {
  const entry = content[key];
  if (!entry || !entry.actions?.[ENTER]) return null;
  return worldDestinations(entry).find(({ action }) => action === ENTER)?.contract ?? null;
}

function staticBoardKnown(key: string): boolean {
  return isLocationKey(key) && !isDelveLocation(key);
}

function unknownTarget({ to }: TransitionContract): string | null {
  switch (to.source) {
    case 'BOARD':
      return staticBoardKnown(to.board) ? null : to.board;
    case 'LEVEL_UP':
      return staticBoardKnown(to.orphanBoard) ? null : to.orphanBoard;
    case 'DELVE':
    case 'LEVEL_DOWN':
    case 'VISIT_EXIT':
      return null;
    default:
      return assertNever(to);
  }
}

function drawnEntries(drawing: StaticBoardDrawing) {
  const drawn = new Set(parseBoardRows(drawing.rows).flat());
  return Object.entries(drawing.legend)
    .filter(([letter]) => drawn.has(letter))
    .map(([, entry]) => entry);
}

function entranceDimensions(
  content: TransitionContent,
  drawings: readonly StaticBoardDrawing[],
): EDimension[] {
  return drawings
    .filter((drawing) =>
      drawnEntries(drawing).some(
        ({ hexobjectKey }) => typeContract(content, hexobjectKey)?.to.source === 'DELVE',
      ),
    )
    .map(({ dimension }) => dimension);
}

function targetDimensions(contract: TransitionContract, entrances: EDimension[]): EDimension[] {
  const { to } = contract;
  const delve = LOCATION_DIMENSIONS[DELVE_LOCATION];
  switch (to.source) {
    case 'BOARD':
      return [LOCATION_DIMENSIONS[to.board as keyof typeof LOCATION_DIMENSIONS]];
    case 'DELVE':
    case 'LEVEL_DOWN':
      return [delve];
    case 'LEVEL_UP':
      return [
        delve,
        LOCATION_DIMENSIONS[to.orphanBoard as keyof typeof LOCATION_DIMENSIONS],
        ...entrances,
      ];
    case 'VISIT_EXIT':
      return entrances;
    default:
      return assertNever(to);
  }
}

function contractFailures(
  owner: string,
  contract: TransitionContract,
  origin: EDimension,
  entrances: EDimension[],
): TransitionFailure[] {
  const target = unknownTarget(contract);
  if (target !== null)
    return [fail('TRANSITION_UNKNOWN_TARGET', `${owner} leads to unknown board "${target}"`)];
  const foreign = targetDimensions(contract, entrances).filter((dimension) => dimension !== origin);
  if (foreign.length === 0 || contract.crossesDimension) return [];
  return [
    fail(
      'TRANSITION_FOREIGN_DIMENSION',
      `${owner} in ${origin} leads to ${[...new Set(foreign)].join(', ')} without crossesDimension`,
    ),
  ];
}

function typeFailures(
  key: string,
  entry: TransitionContentEntry,
  entrances: EDimension[],
): TransitionFailure[] {
  return worldDestinations(entry).flatMap(({ action, contract }) => {
    const owner = `token type "${key}"`;
    if (!contract) return [fail('TRANSITION_CONTRACT_MISSING', `${owner} has no transition`)];
    if (action !== ENTER || !entry.actions?.[ENTER])
      return [fail('TRANSITION_WITHOUT_ENTER', `${owner} has a transition without ENTER`)];
    return contractFailures(owner, contract, entry.dimension, entrances);
  });
}

const OPEN_GROUND = '.';

function markerProblem(drawing: StaticBoardDrawing): string | null {
  const { arrival } = drawing;
  if (!arrival) return 'has no gate back, no entry object and no arrival marker';
  const cell = parseBoardRows(drawing.rows)[arrival.rowIndex]?.[arrival.columnIndex];
  return cell === OPEN_GROUND
    ? null
    : `has its arrival marker on "${cell ?? 'nothing'}", not on open ground`;
}

function arrivalFailures(
  content: TransitionContent,
  drawings: readonly StaticBoardDrawing[],
  target: string,
  origin: string,
): TransitionFailure[] {
  const drawing =
    drawings.find(({ id }) => id === target) ??
    (isLocationKey(target) ? locationRow(target).drawing : undefined);
  if (!drawing)
    return [fail('TRANSITION_NO_ARRIVAL', `board "${target}" has no drawing to arrive on`)];
  const entries = drawnEntries(drawing);
  const gateBack = entries.some(({ hexobjectKey, overrides }) => {
    const contract = typeContract(content, hexobjectKey);
    return (
      !!contract && transitionNamedBoard(withTransitionOverrides(contract, overrides)) === origin
    );
  });
  const entryObject = isLocationKey(target) ? locationRow(target).recipe.entryObject : undefined;
  const byEntry = !!entryObject && entries.some(({ hexobjectKey }) => hexobjectKey === entryObject);
  if (gateBack || byEntry) return [];
  const problem = markerProblem(drawing);
  return problem
    ? [fail('TRANSITION_NO_ARRIVAL', `board "${target}" reached from "${origin}" ${problem}`)]
    : [];
}

function boardTargetOf({ to }: TransitionContract): string | null {
  switch (to.source) {
    case 'BOARD':
      return to.board;
    case 'LEVEL_UP':
      return to.orphanBoard;
    case 'DELVE':
    case 'LEVEL_DOWN':
    case 'VISIT_EXIT':
      return null;
    default:
      return assertNever(to);
  }
}

function originOf({ to }: TransitionContract, drawingId: string): string {
  return to.source === 'LEVEL_UP' ? DELVE_LOCATION : drawingId;
}

function placementFailures(
  content: TransitionContent,
  drawing: StaticBoardDrawing,
  drawings: readonly StaticBoardDrawing[],
  entrances: EDimension[],
): TransitionFailure[] {
  return drawnEntries(drawing).flatMap(({ hexobjectKey, overrides }) => {
    const owner = `"${hexobjectKey}" on "${drawing.id}"`;
    const contract = typeContract(content, hexobjectKey);
    const overridden =
      overrides?.transitionBoard !== undefined ||
      overrides?.transitionCrossesDimension !== undefined;
    if (!contract)
      return overridden
        ? [fail('TRANSITION_WITHOUT_ENTER', `${owner} overrides a transition it has no ENTER for`)]
        : [];
    if (overrides?.transitionBoard !== undefined && contract.to.source !== 'BOARD')
      return [
        fail(
          'TRANSITION_UNKNOWN_TARGET',
          `${owner} overrides the board of a ${contract.to.source}`,
        ),
      ];
    const effective = withTransitionOverrides(contract, overrides);
    const failures = contractFailures(owner, effective, drawing.dimension, entrances);
    const target = boardTargetOf(effective);
    if (failures.length > 0 || target === null) return failures;
    return arrivalFailures(content, drawings, target, originOf(effective, drawing.id));
  });
}

function orphanFailures(
  content: TransitionContent,
  drawings: readonly StaticBoardDrawing[],
): TransitionFailure[] {
  return Object.keys(content).flatMap((key) => {
    const contract = typeContract(content, key);
    if (contract?.to.source !== 'LEVEL_UP' || unknownTarget(contract) !== null) return [];
    return arrivalFailures(content, drawings, contract.to.orphanBoard, DELVE_LOCATION);
  });
}

export function transitionContractFailures(
  content: TransitionContent = CONTENT,
  drawings: readonly StaticBoardDrawing[] = STATIC_DRAWINGS,
): TransitionFailure[] {
  const entrances = entranceDimensions(content, drawings);
  return [
    ...Object.entries(content).flatMap(([key, entry]) => typeFailures(key, entry, entrances)),
    ...drawings.flatMap((drawing) => placementFailures(content, drawing, drawings, entrances)),
    ...orphanFailures(content, drawings),
  ];
}

export function assertTransitionContracts(
  content: TransitionContent = CONTENT,
  drawings: readonly StaticBoardDrawing[] = STATIC_DRAWINGS,
): void {
  const failures = transitionContractFailures(content, drawings);
  if (failures.length === 0) return;
  throw new BoardCatalogueError(
    failures[0].code,
    failures.map(({ code, message }) => `${code} ${message}`).join('\n'),
  );
}
