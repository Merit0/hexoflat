import { openingRefusal, portalPlaces, teleportRefusal, vacantCell } from './options';
import { boardByIdOf, closeHeroPortal } from './close-hero-portal';
import { endpointOn, HERO_PORTAL_LIFETIME_MS } from './state';
import { homeOf, journeyOf } from '../world/journey';
import { usePriceOf } from '../content/content-accessors';
import { consumeFromDraft, type IInventoryDraft } from '../inventory/apply-stock';
import { spendWill } from '../knowledge/will';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { toolsOf } from '../tools/hero-tools';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { arrivalStream, changeBoard, refuse } from '../world/change-board';
import { freeCellNear } from '../world/cell-entry';
import { croupierOf } from '../world/game-boards';
import type { ServerWorld } from '../world/server-world';
import { boardCellsWithTokens, tokenCellOf, tokenOnBoard } from '../world/token-commands';
import type { WorldFinders } from '../world/world-finders';
import type { TravelRun, TravelOutcome } from '../world/travel-types';
import type { WorldOutcome, WorldRun } from '../world/world-commands';
import type { ToolUse } from '../token-interaction/interaction-options';

type PortalRun = WorldRun & Pick<WorldFinders, 'loadStored'>;

const CAMP_SPOT = { columnIndex: 8, rowIndex: 7 };
const PORTAL = HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT;
const SCROLL = HEXOBJECT_KEYS.HERO_PORTAL;

function campTarget(camp: ServerWorld) {
  const board = boardCellsWithTokens(camp.map);
  return board.cells
    .filter((cell) => vacantCell(board, cell))
    .sort((a, b) => hexDistance(a.coordinates, CAMP_SPOT) - hexDistance(b.coordinates, CAMP_SPOT))
    .find(({ coordinates }) => freeCellNear(board, coordinates))?.coordinates;
}

export function openHeroPortal(run: PortalRun, { toolId, at }: ToolUse): WorldOutcome {
  const { world, inventory, progress: current } = run;
  const refusal = openingRefusal(world, current) ?? teleportRefusal(current);
  if (refusal) return refuse(refusal);
  const hand = toolsOf(run.heroId).find(
    ({ slot }) => inventory.equip[slot]?.id === toolId && inventory.equip[slot]?.key === SCROLL,
  );
  if (!hand) return refuse('NO_SCROLL');
  if (!portalPlaces(world).some((place) => coordinateKey(place) === coordinateKey(at)))
    return refuse('NO_PORTAL_SPACE');
  const camp = run.loadStored(homeOf(journeyOf(current)).board);
  if (!camp) return refuse('NO_CAMP');
  const campAt = campTarget(camp);
  if (!campAt) return refuse('NO_PORTAL_SPACE');
  const cost = usePriceOf(SCROLL);
  if (!cost) throw new Error('HERO_PORTAL_PRICE_MISSING');
  const progress = structuredClone(current);
  const payment = spendWill(progress.knowledge, cost, 'action', coordinateKey(at));
  if (!payment.ok) return refuse('INSUFFICIENT_WILL', payment.events);
  progress.knowledge.revision++;
  const draft: IInventoryDraft = { current: inventory, events: payment.events };
  if (!consumeFromDraft(draft, SCROLL, 1, hand.slot) || !draft.current) return refuse('NO_SCROLL');
  const placed = croupierOf(world.map).placeNewPair(
    { board: world.map, at },
    { board: camp.map, at: campAt },
    PORTAL,
  );
  if (placed.kind === 'REFUSED') return refuse('HERO_PORTAL_PLACEMENT_REFUSED');
  progress.heroPortal = {
    origin: { mapId: world.map.id, tokenId: placed.first.id },
    camp: { mapId: camp.map.id, tokenId: placed.second.id },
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
  const { heroPortal } = run.progress;
  if (!heroPortal || heroPortal.origin.tokenId !== originId) return refuse('NOT_YOUR_PORTAL');
  if (run.now < heroPortal.expiresAt) return refuse('PORTAL_ACTIVE');
  const progress = structuredClone(run.progress);
  const events: WorldOutcome['events'] = [];
  closeHeroPortal(boardByIdOf(run), progress, events);
  return { ok: true, world: run.world, progress, inventory: run.inventory, events, effects: [] };
}

export function enterHeroPortal(
  run: TravelRun,
  heroAt: IHexCoordinates,
  targetId: string,
): TravelOutcome {
  const { heroPortal } = run.progress;
  if (!heroPortal || endpointOn(heroPortal, run.world.map.id)?.tokenId !== targetId)
    return refuse('NOT_YOUR_PORTAL');
  if (run.now >= heroPortal.expiresAt) return refuse('PORTAL_EXPIRED');
  const toCamp = run.world.map.id === heroPortal.origin.mapId;
  const endpoint = toCamp ? heroPortal.camp : heroPortal.origin;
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
