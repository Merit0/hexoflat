import {
  applyDelveProjection,
  type DelveProgressProjection,
} from '@/services/delves/delve-projection';
import {
  applyEffortProjection,
  type EffortProgressProjection,
} from '@/services/effort/effort-projection';
import {
  applyQuestProjection,
  resetQuestProjection,
  type QuestProgressProjection,
} from '@/services/quests/quest-projection';
import { resetQuestRun } from '@/services/quests/quest-run-projection';
import { dismissQuestResult } from '@/services/quests/quest-result';
import {
  restoreQuestRun,
  runQuestCommand,
  type QuestRunAnswer,
} from '@/services/quests/quest-run-transport';
import type { HexEngineCommand } from '@hexoflat/engine/commands/hex-engine-commands';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { getAuthToken } from '@/api/auth-token';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import type { DomainEvent } from '@hexoflat/engine/commands/types';
import type { TileDiff } from '@hexoflat/engine/world/tile-diff';
import type { WorldEffect } from '@hexoflat/engine/world/server-ports';
import { i18n } from '@/i18n';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import {
  PlayerSocket,
  PlayerSocketError,
  type HeroSnapshot,
  type PlayerCommandResponse,
  type PlayerEnvelope,
  type ProjectedAggregate,
  type WorldCommandResponse,
} from '@/services/player/player-socket';
import { reloadWorldCache, reloadWorldDocument } from '@/services/player/world-cache';
import { isUnsupportedSave } from '@/services/player/save-load-error';
import { resetWorldSync } from '@/services/player/world-sync';
import {
  refusedWorldCommand,
  type TWorldCommand,
  type WorldCommandResult,
} from './world-command-result';
import {
  flushExpedition,
  onExpeditionTakenOver,
  startExpeditionSync,
  stopExpeditionSync,
} from '@/services/player/expedition-sync';
import { observeServerClock } from '@/services/battle/battle-clock';
import {
  reportHeroElsewhere,
  reportMapAccepted,
  reportMapMismatch,
} from '@/services/world/presence-location';
import { HERO_ELSEWHERE } from '@hexoflat/engine/world/enter-rule';
import { MAP_MISMATCH } from '@hexoflat/engine/world/map-guard';
import { bindInventoryMirror } from './inventory-mirror';
import type { PortalLink } from '@hexoflat/engine/portal/portal-state';
import type { KnowledgeState } from '@hexoflat/engine/knowledge/state';
import { failInventoryStartup, inventorySession, resetInventorySession } from './inventory-session';
import { readInventoryState, writeInventoryState } from './inventory-store-io';
import { applyTraderProjection, resetTraderProjection } from '@/services/trade/trader-projection';
import type { TraderProjection } from '@/services/trade/trader-projection';

export const CAMP_FIRST_CHEST_REWARD = 'camp-first-chest';

const socket = new PlayerSocket();
let chain: Promise<unknown> = Promise.resolve();
let epoch = 0;

export function currentPlayerSession(): () => boolean {
  const started = epoch;
  return () => started === epoch && inventorySession.status === 'live';
}

function stores() {
  return { inventory: useHeroInventoryStore(), stash: useHeroStashStore() };
}

function warn(text: string): void {
  useHeroToolStore().setActionMessage(text, null, null, 'warn');
}

function applyInventory(projection: ProjectedAggregate | undefined): void {
  if (!projection) return;
  const state = projection.state as InventoryState;
  writeInventoryState(stores(), { ...state, revision: projection.revision });
}

type KnowledgeListener = (knowledge: KnowledgeState | null) => void;
let knowledgeListener: KnowledgeListener | null = null;

let portalListener: ((portal: PortalLink | null) => void) | null = null;

let healthListener: ((health: NonNullable<typeof inventorySession.health>) => void) | null = null;

export function bindHealthListener(listener: typeof healthListener): void {
  healthListener = listener;
}

let killsListener: ((kills: number) => void) | null = null;

export function bindKillsListener(listener: typeof killsListener): void {
  killsListener = listener;
}

let paidStepsListener: ((paidSteps: number) => void) | null = null;

let stepsListener: ((steps: number) => void) | null = null;

export function bindStepsListener(listener: typeof stepsListener): void {
  stepsListener = listener;
}

export function bindPaidStepsListener(listener: typeof paidStepsListener): void {
  paidStepsListener = listener;
}

export function bindPortalListener(listener: typeof portalListener): void {
  portalListener = listener;
}

export function bindKnowledgeListener(listener: KnowledgeListener | null): void {
  knowledgeListener = listener;
}

export function applyProgress(projection: ProjectedAggregate | undefined): void {
  if (!projection) return;
  const progress = projection.state as Partial<Omit<ProgressState, 'quests' | 'traders'>> &
    QuestProgressProjection &
    DelveProgressProjection &
    EffortProgressProjection &
    Partial<TraderProjection>;
  applyTraderProjection(progress);
  applyQuestProjection(progress);
  applyDelveProjection(progress);
  applyEffortProjection(progress);
  inventorySession.claimedRewards = progress.claimedRewards ?? [];
  inventorySession.progressRevision = projection.revision;
  inventorySession.knowledge = progress.knowledge ?? null;
  inventorySession.presence = progress.presence ?? null;
  inventorySession.steps = progress.steps ?? 0;
  stepsListener?.(inventorySession.steps);
  inventorySession.paidSteps = progress.paidSteps ?? 0;
  paidStepsListener?.(inventorySession.paidSteps);
  inventorySession.portal = progress.portal ?? null;
  portalListener?.(inventorySession.portal);
  inventorySession.graveExitWarningAcknowledged = progress.graveExitWarningAcknowledged ?? false;
  inventorySession.kills = progress.kills ?? 0;
  killsListener?.(inventorySession.kills);
  inventorySession.health = progress.health ?? null;
  if (inventorySession.health) healthListener?.(inventorySession.health);
  knowledgeListener?.(inventorySession.knowledge);
}

function applySnapshot(aggregates: HeroSnapshot['aggregates']): void {
  applyInventory(aggregates.inventory);
  applyProgress(aggregates.progress);
}

function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = chain.then(job);
  chain = run.catch(() => undefined);
  return run;
}

function envelope(
  type: string,
  payload: Record<string, unknown>,
  expectedRevision: number,
  aggregate: PlayerEnvelope['aggregate'] = 'inventory',
  revision: number | null = expectedRevision,
): PlayerEnvelope {
  return {
    commandId: crypto.randomUUID(),
    heroId: inventorySession.heroId,
    aggregate,
    expectedRevision,
    command: {
      type,
      payload: {
        heroId: inventorySession.heroId,
        ...(revision === null ? {} : { revision }),
        ...payload,
      },
    },
  };
}

function lost(error: unknown): void {
  epoch += 1;
  if (error instanceof PlayerSocketError && error.code === 'SESSION_TAKEN_OVER') {
    inventorySession.status = 'taken-over';
    warn(i18n.global.t('player.sync.takenOver'));
    return;
  }
  inventorySession.status = 'offline';
  warn(i18n.global.t('player.sync.offline'));
}

async function sendMirrored(env: PlayerEnvelope, jobEpoch: number): Promise<void> {
  if (jobEpoch !== epoch || inventorySession.status !== 'live') return;
  let response: PlayerCommandResponse;
  try {
    response = await socket.send(env);
  } catch (error) {
    lost(error);
    return;
  }
  if (jobEpoch !== epoch) return;
  applyProgress(response.aggregates.progress);
  const confirmed = response.aggregates.inventory?.revision;
  if (response.result === 'applied' && confirmed === env.expectedRevision + 1) return;
  epoch += 1;
  applySnapshot(response.aggregates);
  warn(i18n.global.t('player.sync.restored'));
}

function mapCommand(command: HexEngineCommand): { type: string; payload: Record<string, unknown> } {
  switch (command.type) {
    case 'GRANT_ITEM':
      return {
        type: 'DEV_GRANT_ITEM',
        payload: { key: command.payload.key, amount: command.payload.amount },
      };
    case 'CONSUME_ITEM':
      return {
        type: 'DEV_CONSUME_ITEM',
        payload: { key: command.payload.key, amount: command.payload.amount },
      };
    default: {
      const payload: Record<string, unknown> = { ...command.payload };
      delete payload.heroId;
      delete payload.revision;
      return { type: command.type, payload };
    }
  }
}

function send(type: string, payload: Record<string, unknown>, expected: number): void {
  const env = envelope(type, payload, expected);
  const jobEpoch = epoch;
  void enqueue(() => sendMirrored(env, jobEpoch));
}

bindInventoryMirror({
  command(command, before) {
    if (inventorySession.status !== 'live') return;
    const mapped = mapCommand(command);
    send(mapped.type, mapped.payload, before.revision);
  },
});

export async function startPlayerSession(heroId: string): Promise<boolean> {
  const token = getAuthToken();
  if (!token) return false;
  resetInventorySession();
  inventorySession.heroId = heroId;
  inventorySession.status = 'connecting';
  const started = ++epoch;
  try {
    socket.onTakenOver(() => lost(new PlayerSocketError('SESSION_TAKEN_OVER')));
    await socket.connect(token);
    const snapshot = await socket.subscribe(heroId);
    applySnapshot(snapshot.aggregates);
    inventorySession.sessionToken = snapshot.sessionToken ?? null;
    await startExpeditionSync();
    await reloadWorldCache();
    await restoreQuestRun();
    inventorySession.status = 'live';
    onExpeditionTakenOver(() => lost(new PlayerSocketError('SESSION_TAKEN_OVER')));
    return true;
  } catch (error) {
    if (started === epoch) failInventoryStartup(isUnsupportedSave(error));
    return false;
  }
}

export function endPlayerSession(): void {
  epoch += 1;
  stopExpeditionSync();
  resetWorldSync();
  socket.close();
  resetInventorySession();
  resetTraderProjection();
  resetQuestProjection();
  applyDelveProjection({});
  applyEffortProjection({});
  resetQuestRun();
  dismissQuestResult();
}

export function settleInventorySync(): Promise<void> {
  return chain.then(() => flushExpedition());
}

export function pushInventoryFixture(): void {
  if (inventorySession.status !== 'live') return;
  const current = readInventoryState(stores());
  inventorySession.revision = current.revision + 1;
  send('DEV_SET_INVENTORY', { inventory: current }, current.revision);
}

export type ClaimOutcome = { ok: true } | { ok: false; code: string };

export interface InventoryCommandResult {
  ok: boolean;
  code?: string;
  events: PlayerCommandResponse['events'];
}

export function sendInventoryCommand(
  type: string,
  payload: Record<string, unknown>,
): Promise<InventoryCommandResult> {
  if (inventorySession.status !== 'live') {
    return Promise.resolve({ ok: false, code: 'OFFLINE', events: [] });
  }
  const isCurrent = currentPlayerSession();
  const changed = { ok: false, code: 'CONTEXT_CHANGED', events: [] };
  return enqueue(async (): Promise<InventoryCommandResult> => {
    if (!isCurrent()) return changed;
    try {
      const response = await socket.send(envelope(type, payload, inventorySession.revision));
      if (!isCurrent()) return changed;
      applySnapshot(response.aggregates);
      const ok = response.result === 'applied';
      return {
        ok,
        ...(ok ? {} : { code: response.code ?? response.result }),
        events: response.events,
      };
    } catch (error) {
      if (!isCurrent()) return changed;
      lost(error);
      const code = error instanceof PlayerSocketError ? error.code : 'OFFLINE';
      return { ok: false, code, events: [] };
    }
  });
}

export function grantTokenFixture(spec: { type: string }): Promise<InventoryCommandResult> {
  return sendInventoryCommand('DEV_GRANT_ITEM', { key: spec.type, amount: 1, token: spec });
}

export async function claimCampChest(): Promise<ClaimOutcome> {
  if (inventorySession.claimedRewards.includes(CAMP_FIRST_CHEST_REWARD)) return { ok: true };
  const answer = await sendInventoryCommand('CLAIM_CAMP_CHEST', {});
  return answer.ok || answer.code === 'ALREADY_CLAIMED'
    ? { ok: true }
    : { ok: false, code: answer.code ?? 'REJECTED' };
}

export interface ProgressResult {
  ok: boolean;
  code?: string;
  knowledge: KnowledgeState | null;
  events?: PlayerCommandResponse['events'];
}

export function sendProgress(
  type: string,
  payload: Record<string, unknown>,
  options: { withKnowledgeRevision?: boolean; withProgressRevision?: boolean } = {},
): Promise<ProgressResult> {
  if (inventorySession.status !== 'live') {
    return Promise.resolve({ ok: false, code: 'OFFLINE', knowledge: inventorySession.knowledge });
  }
  const isCurrent = currentPlayerSession();
  const changed = { ok: false, code: 'CONTEXT_CHANGED', knowledge: null };
  return enqueue(async (): Promise<ProgressResult> => {
    if (!isCurrent()) return changed;
    const expectedRevision = inventorySession.progressRevision;
    const revision = options.withProgressRevision
      ? expectedRevision
      : options.withKnowledgeRevision !== false
        ? (inventorySession.knowledge?.revision ?? 0)
        : null;
    let response: PlayerCommandResponse;
    try {
      response = await socket.send(envelope(type, payload, expectedRevision, 'progress', revision));
    } catch (error) {
      if (!isCurrent()) return changed;
      lost(error);
      const code = error instanceof PlayerSocketError ? error.code : 'OFFLINE';
      return { ok: false, code, knowledge: inventorySession.knowledge };
    }
    if (!isCurrent()) return changed;
    applyProgress(response.aggregates.progress);
    if (response.result === 'conflict') warn(i18n.global.t('player.sync.restored'));
    return {
      ok: response.result === 'applied',
      ...(response.result === 'applied' ? {} : { code: response.code ?? response.result }),
      knowledge: inventorySession.knowledge,
      events: response.events,
    };
  });
}

export function sendQuestCommand(
  type: string,
  payload: Record<string, unknown>,
  isCurrent: () => boolean = () => true,
): Promise<QuestRunAnswer> {
  if (inventorySession.status !== 'live') {
    return Promise.resolve({ ok: false, code: 'OFFLINE', events: [] });
  }
  const sentEpoch = epoch;
  return enqueue(() =>
    runQuestCommand(
      {
        socket,
        isCurrent: () => epoch === sentEpoch && isCurrent(),
        heroId: inventorySession.heroId,
        progressRevision: inventorySession.progressRevision,
        applyProgress,
        applyInventory: (projection) => {
          if (projection && projection.revision !== inventorySession.revision) {
            applyInventory(projection);
          }
        },
        lost,
      },
      type,
      payload,
    ),
  );
}

export async function ensurePresence(
  now: { locationKey: string; mapId: string } | null,
): Promise<boolean> {
  if (!now) return true;
  const known = inventorySession.presence;
  if (known && known.locationKey === now.locationKey && known.mapId === now.mapId) return true;
  const result = await sendWorldCommand('WORLD_ENTER', { locationKey: now.locationKey });
  if (result.code !== HERO_ELSEWHERE) return true;
  reportHeroElsewhere();
  return false;
}

export { reloadWorldCache, reloadWorldDocument };

export { refusedWorldCommand, type WorldCommandResult };

export function sendWorldCommand(
  type: TWorldCommand,
  payload: Record<string, unknown>,
): Promise<WorldCommandResult> {
  const mapId = typeof payload.expectedMapId === 'string' ? { mapId: payload.expectedMapId } : {};
  const failed = (code: string) => refusedWorldCommand(code, mapId.mapId);
  if (inventorySession.status !== 'live') return Promise.resolve(failed('OFFLINE'));
  return enqueue(async (): Promise<WorldCommandResult> => {
    const env: PlayerEnvelope = {
      commandId: crypto.randomUUID(),
      heroId: inventorySession.heroId,
      aggregate: 'progress',
      expectedRevision: inventorySession.progressRevision,
      command: { type, payload: { heroId: inventorySession.heroId, ...payload } },
    };
    let response: WorldCommandResponse;
    const sentAt = Date.now();
    try {
      response = await socket.sendWorld(env);
    } catch (error) {
      lost(error);
      const code = error instanceof PlayerSocketError ? error.code : 'OFFLINE';
      return failed(code === 'DISCONNECTED' ? 'CONNECTION_LOST' : code);
    }
    if (typeof response.serverNowMs === 'number') {
      observeServerClock(response.serverNowMs, sentAt, Date.now());
    }
    applyProgress(response.aggregates.progress);
    const inventory = response.aggregates.inventory;
    if (inventory && inventory.revision !== inventorySession.revision) applyInventory(inventory);
    if (response.code === MAP_MISMATCH) reportMapMismatch();
    else if (response.result === 'applied' && mapId.mapId) reportMapAccepted();
    if (response.result === 'conflict') warn(i18n.global.t('player.sync.restored'));
    const common = {
      tileDiffs: response.tileDiffs as TileDiff[],
      tokenEvents: response.tokenEvents,
      events: response.events as DomainEvent[],
      effects: response.effects as WorldEffect[],
      engagement: (response.engagement as ClientEngagement | null | undefined) ?? null,
      travel: response.travel,
      touched: response.touched,
      steps: response.steps ?? [],
      serverNowMs: response.serverNowMs ?? null,
      ...(response.replayed ? { replayed: true } : {}),
      ...mapId,
    };
    if (response.result !== 'applied') {
      return { ...common, ok: false, code: response.code ?? response.result };
    }
    return { ...common, ok: true, ...(response.code ? { code: response.code } : {}) };
  });
}

export function pushHealthFixture(current: number): Promise<ProgressResult> {
  return sendProgress('DEV_SET_HEALTH', { current }, { withKnowledgeRevision: false });
}

export function pushKnowledgeFixture(knowledge: KnowledgeState): void {
  if (inventorySession.status !== 'live') return;
  inventorySession.knowledge = knowledge;
  void sendProgress('DEV_SET_KNOWLEDGE', { knowledge });
}
