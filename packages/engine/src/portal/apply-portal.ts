import type { DomainEvent } from '../commands/types';
import { consumeFromDraft, countInDraft, type IInventoryDraft } from '../inventory/apply-stock';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import type {
  BoundActionContext,
  HexEngineActionContext,
  HexEngineState,
} from '../commands/apply-command';
import type { EnterPortalCommand, OpenPortalCommand } from '../commands/hex-engine-commands';
import { EHexActionType } from '../enums/hex-action-type';
import type { KnowledgeState } from '../knowledge/state';
import { spendWill, willRejected } from '../knowledge/will';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { CAMP_LOCATION, type LocationKey } from '../registry/location-key';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { placeReturnPortal } from './portal-placement';
import {
  closePortalOnTransition,
  planPortalEntry,
  planPortalOpening,
  resolvePortalCost,
  type LocationTransition,
  type OpenPortalRejection,
} from './portal-rules';
import type { PortalCloseReason, PortalLink } from './portal-state';

interface PortalRemoval {
  locationKey: LocationKey;
  mapId: string | null;
  hex: IHexCoordinates;
  tokenId: string | null;
}

const ref = (target: IHexCoordinates) => `${EHexActionType.USE}:${coordinateKey(target)}`;

function openRejected(
  heroId: string,
  target: IHexCoordinates,
  reason: OpenPortalRejection | 'NO_LOCATION' | 'TOKEN_REFUSED',
): DomainEvent {
  return { type: 'PORTAL_OPEN_REJECTED', payload: { heroId, target, reason } };
}

function ownScrolls(inventory: IInventoryDraft, heroId: string, key: THexobjectKey): number {
  return inventory.current?.heroId === heroId ? countInDraft(inventory, key) : 0;
}

type ScrollPayment =
  | { ok: true; cost: number; events: DomainEvent[] }
  | { ok: false; reason: OpenPortalRejection; events: DomainEvent[] };

type ScrollCharge =
  | { ok: true; cost: number; knowledge: KnowledgeState }
  | { ok: false; reason: OpenPortalRejection; events: DomainEvent[] };

function planReturnScrollCharge(
  heroId: string,
  knowledge: KnowledgeState | undefined,
  inventory: IInventoryDraft,
  reference: string,
): ScrollCharge {
  const ownKnowledge = knowledge?.heroId === heroId ? knowledge : undefined;
  const costPlan = resolvePortalCost(
    ownKnowledge?.skills,
    ownScrolls(inventory, heroId, HEXOBJECT_KEYS.RETURN_SCROLL),
  );
  if (!costPlan.ok) {
    const reason =
      ownKnowledge || costPlan.reason === 'NO_SCROLL' ? costPlan.reason : 'NO_WILL_STATE';
    const events = reason === 'NO_WILL_STATE' ? [willRejected(heroId, reason, reference)] : [];
    return { ok: false, reason, events };
  }
  const { cost } = costPlan;
  if (!ownKnowledge) return { ok: false, reason: 'NO_WILL_STATE', events: [] };
  if (ownKnowledge.current < cost) {
    const reason = 'INSUFFICIENT_WILL';
    return { ok: false, reason, events: [willRejected(heroId, reason, reference)] };
  }
  return { ok: true, cost, knowledge: ownKnowledge };
}

function chargeReturnScroll(
  charge: Extract<ScrollCharge, { ok: true }>,
  inventory: IInventoryDraft,
  reference: string,
): ScrollPayment {
  if (!consumeFromDraft(inventory, HEXOBJECT_KEYS.RETURN_SCROLL, 1)) {
    return { ok: false, reason: 'NO_SCROLL', events: [] };
  }
  const { events } = spendWill(charge.knowledge, charge.cost, 'action', reference);
  charge.knowledge.revision++;
  return { ok: true, cost: charge.cost, events };
}

export function payForReturnScroll(
  heroId: string,
  knowledge: KnowledgeState | undefined,
  inventory: IInventoryDraft,
  reference: string,
): ScrollPayment {
  const charge = planReturnScrollCharge(heroId, knowledge, inventory, reference);
  return charge.ok ? chargeReturnScroll(charge, inventory, reference) : charge;
}

export function applyOpenPortal(
  state: HexEngineState,
  { heroId, target }: OpenPortalCommand['payload'],
  ctx: BoundActionContext,
): DomainEvent[] {
  const hero = state.heroes[heroId];
  if (!hero) return [openRejected(heroId, target, 'HERO_NOT_FOUND')];
  if (!state.location) return [openRejected(heroId, target, 'NO_LOCATION')];

  const plan = planPortalOpening(
    state.map,
    hero,
    state.heroes,
    target,
    state.location,
    ctx.worldMap.combatActive,
  );
  if (!plan.ok) return [openRejected(heroId, target, plan.reason)];

  const charge = planReturnScrollCharge(heroId, state.knowledge, ctx.inventory, ref(target));
  if (!charge.ok) return [...charge.events, openRejected(heroId, target, charge.reason)];

  const originTokenId = placeReturnPortal(state.map, target);
  if (!originTokenId) return [openRejected(heroId, target, 'TOKEN_REFUSED')];
  const paid = chargeReturnScroll(charge, ctx.inventory, ref(target));
  if (!paid.ok) throw new Error(`RETURN_SCROLL_CHARGE_FAILED: ${paid.reason}`);
  const { cost, events } = paid;
  const link: PortalLink = { ...plan.link, originTokenId };
  hero.portal = link;

  events.push({
    type: 'PORTAL_OPENED',
    payload: {
      heroId,
      target: { ...target },
      link,
      oneWay: link.campHex === null,
      willSpent: cost,
    },
  });
  return events;
}

export function applyEnterPortal(
  state: HexEngineState,
  { heroId }: EnterPortalCommand['payload'],
  ctx: HexEngineActionContext,
): DomainEvent[] {
  const reject = (reason: string): DomainEvent[] => [
    { type: 'PORTAL_ENTER_REJECTED', payload: { heroId, reason } },
  ];
  const hero = state.heroes[heroId];
  if (!hero) return reject('HERO_NOT_FOUND');
  if (!state.location) return reject('NO_LOCATION');

  const plan = planPortalEntry(state.map, hero, state.location, ctx.worldMap.combatActive);
  if (!plan.ok) return reject(plan.reason);

  const { destination } = plan;
  const events: DomainEvent[] = [
    {
      type: 'PORTAL_ENTERED',
      payload: {
        heroId,
        from: state.location.locationKey,
        to: destination.locationKey,
        toMapId: destination.mapId,
        arrivalNear: destination.arrivalNear,
        portalHex: plan.portalHex,
      },
    },
  ];
  if (destination.closesPair) {
    events.push(closeEvent(heroId, 'RETURNED', hero.portal!));
    hero.portal = null;
  }
  return events;
}

export function closePortalIfOpen(
  state: HexEngineState,
  heroId: string,
  transition: LocationTransition,
): DomainEvent[] {
  const hero = state.heroes[heroId];
  if (!hero) return [];
  const result = closePortalOnTransition(hero, transition);
  if (!result.closes) return [];
  hero.portal = null;
  return [closeEvent(heroId, result.reason, result.link)];
}

export function closeEvent(
  heroId: string,
  reason: PortalCloseReason,
  link: PortalLink,
): DomainEvent {
  const remove: PortalRemoval[] = [
    {
      locationKey: link.originLocationKey,
      mapId: link.originMapId,
      hex: link.originHex,
      tokenId: link.originTokenId,
    },
  ];
  if (link.campHex)
    remove.push({
      locationKey: CAMP_LOCATION,
      mapId: null,
      hex: link.campHex,
      tokenId: link.campTokenId,
    });
  return { type: 'PORTAL_CLOSED', payload: { heroId, reason, remove } };
}
