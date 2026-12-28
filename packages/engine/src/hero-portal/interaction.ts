import { cellOptions, vacantCell } from './options';
import { settleReturnPair } from './pair';
import { endpointOn, HERO_PORTAL_LIFETIME_MS } from './state';
import { homeOf, journeyOf } from '../world/journey';
import { usePriceOf } from '../content/content-accessors';
import { consumeFromDraft, type IInventoryDraft } from '../inventory/apply-stock';
import { spendWill } from '../knowledge/will';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { isCampLocation } from '../registry/location-key';
import { toolsOf } from '../tools/hero-tools';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { arrivalStream, changeBoard, refuse } from '../world/change-board';
import { freeCellNear } from '../world/cell-entry';
import { croupierOf } from '../world/game-boards';
import type { ServerWorld } from '../world/server-world';
import { boardCellsWithTokens, tokenCellOf, tokenOnBoard } from '../world/token-commands';
import type { WorldFinders } from '../world/world-finders';
import type { TravelRun, TravelOutcome } from '../world/travel-types';
import { worldBattleOpen, type WorldOutcome, type WorldRun } from '../world/world-commands';
import type { Interaction } from '../token-interaction/interact';

type PortalRun = WorldRun & Pick<WorldFinders, 'loadStored'>;

const CAMP_SPOT = { columnIndex: 8, rowIndex: 7 };
const PORTAL = HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT;
const SCROLL = HEXOBJECT_KEYS.HERO_PORTAL;
export const tableRule =
  'Spend one scroll and its Will price to place a pair, then remove both discs on return, another crossing or after five minutes.';

function campTarget(camp: ServerWorld) {
  const board = boardCellsWithTokens(camp.map);
  return board.cells
    .filter((cell) => vacantCell(board, cell))
    .sort((a, b) => hexDistance(a.coordinates, CAMP_SPOT) - hexDistance(b.coordinates, CAMP_SPOT))
    .find(({ coordinates }) => freeCellNear(board, coordinates))?.coordinates;
}

export function openHeroPortal(
  run: PortalRun,
  { toolId, cell }: Extract<Interaction, { action: 'USE' }>,
): WorldOutcome {
  if (worldBattleOpen(run.world)) return refuse('BATTLE_OPEN');
  const { world, inventory, progress: current } = run;
  if (current.returnPair) return refuse('PORTAL_ALREADY_OPEN');
  if (!current.teleport) return refuse('TELEPORT_LOCKED');
  if (isCampLocation(world.locationKey)) return refuse('IN_CAMPING');
  const hand = toolsOf(run.heroId).find(
    ({ slot }) => inventory.equip[slot]?.id === toolId && inventory.equip[slot]?.key === SCROLL,
  );
  if (!hand) return refuse('NO_SCROLL');
  const options = cellOptions(world, current, inventory.equip);
  if (
    !options.some(
      (option) => option.toolId === toolId && coordinateKey(option.cell) === coordinateKey(cell),
    )
  )
    return refuse('NO_PORTAL_SPACE');
  const camp = run.loadStored(homeOf(journeyOf(current)).board);
  if (!camp) return refuse('NO_CAMP');
  const at = campTarget(camp);
  if (!at) return refuse('NO_PORTAL_SPACE');
  const cost = usePriceOf(SCROLL);
  if (!cost) throw new Error('HERO_PORTAL_PRICE_MISSING');
  const progress = structuredClone(current);
  const payment = spendWill(progress.knowledge, cost, 'action', coordinateKey(cell));
  if (!payment.ok) return refuse('INSUFFICIENT_WILL', payment.events);
  progress.knowledge.revision++;
  const draft: IInventoryDraft = { current: inventory, events: payment.events };
  if (!consumeFromDraft(draft, SCROLL, 1, hand.slot) || !draft.current) return refuse('NO_SCROLL');
  const pair = croupierOf(world.map).placeNewPair(
    { board: world.map, at: cell },
    { board: camp.map, at },
    PORTAL,
  );
  if (pair.kind === 'REFUSED') return refuse('HERO_PORTAL_PLACEMENT_REFUSED');
  progress.returnPair = {
    origin: { mapId: world.map.id, tokenId: pair.first.id },
    camp: { mapId: camp.map.id, tokenId: pair.second.id },
    expiresAt: run.now + HERO_PORTAL_LIFETIME_MS,
  };
  draft.events.push({ type: 'HERO_PORTALS_OPENED', payload: { heroId: run.heroId } });
  return {
    ok: true,
    world,
    progress,
    inventory: draft.current,
    events: draft.events,
    effects: [],
  };
}

export function expireHeroPortal(
  run: WorldRun & Pick<WorldFinders, 'loadById'>,
  originId: string,
): WorldOutcome {
  const pair = run.progress.returnPair;
  if (!pair || pair.origin.tokenId !== originId) return refuse('NOT_YOUR_PORTAL');
  if (run.now < pair.expiresAt) return refuse('PORTAL_ACTIVE');
  const progress = structuredClone(run.progress);
  const events: WorldOutcome['events'] = [];
  settleReturnPair(run, progress, events);
  return { ok: true, world: run.world, progress, inventory: run.inventory, events, effects: [] };
}

export function enterHeroPortal(
  run: TravelRun,
  heroAt: IHexCoordinates,
  targetId: string,
): TravelOutcome {
  const pair = run.progress.returnPair;
  if (!pair || endpointOn(pair, run.world.map.id)?.tokenId !== targetId)
    return refuse('NOT_YOUR_PORTAL');
  if (run.now >= pair.expiresAt) return refuse('PORTAL_EXPIRED');
  const toCamp = run.world.map.id === pair.origin.mapId;
  const endpoint = toCamp ? pair.camp : pair.origin;
  const destination = run.loadById(endpoint.mapId);
  if (!destination || tokenOnBoard(destination.map, endpoint.tokenId)?.hexobjectKey !== PORTAL)
    return refuse('NO_PORTAL_BACK');
  const cell = tokenCellOf(destination.map, endpoint.tokenId);
  if (!cell) return refuse('NO_PORTAL_BACK');
  const arrival = freeCellNear(
    boardCellsWithTokens(destination.map),
    cell.coordinates,
    arrivalStream(destination, run.progress),
  );
  if (!arrival) return refuse('NO_ARRIVAL');
  return changeBoard(run, {
    to: destination.locationKey,
    destination,
    arrival,
    leftAt: heroAt,
    via: 'portal',
    portalId: targetId,
    progress: structuredClone(run.progress),
    inventory: run.inventory,
    events: [{ type: 'HERO_PORTAL_CROSSED', payload: { ...cell.coordinates } }],
    effects: [],
  });
}
