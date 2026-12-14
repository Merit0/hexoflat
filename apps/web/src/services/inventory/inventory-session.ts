import type { PortalLink } from '@hexoflat/engine/portal/portal-state';
import type { KnowledgeState } from '@hexoflat/engine/knowledge/state';

export type TSessionStatus = 'offline' | 'connecting' | 'live' | 'taken-over';

export const LOCAL_HERO_ID = 'hero';

export const inventorySession = {
  status: 'offline' as TSessionStatus,
  unsupportedSave: false,
  heroId: LOCAL_HERO_ID,
  revision: 0,
  idSeq: 0,
  claimedRewards: [] as string[],
  progressRevision: 0,
  knowledge: null as KnowledgeState | null,
  presence: null as ServerPresence | null,
  steps: 0,
  paidSteps: 0,
  kills: 0,
  graveExitWarningAcknowledged: false,
  portal: null as PortalLink | null,
  health: null as { current: number; bonus: number; debt: number } | null,
  sessionToken: null as string | null,
};

export interface ServerPresence {
  locationKey: string;
  mapId: string;
  coordinates: { columnIndex: number; rowIndex: number };
}

export function failInventoryStartup(unsupportedSave: boolean): void {
  inventorySession.status = 'offline';
  inventorySession.unsupportedSave = unsupportedSave;
}

export function resetInventorySession(): void {
  inventorySession.status = 'offline';
  inventorySession.unsupportedSave = false;
  inventorySession.heroId = LOCAL_HERO_ID;
  inventorySession.revision = 0;
  inventorySession.idSeq = 0;
  inventorySession.claimedRewards = [];
  inventorySession.progressRevision = 0;
  inventorySession.knowledge = null;
  inventorySession.presence = null;
  inventorySession.steps = 0;
  inventorySession.paidSteps = 0;
  inventorySession.kills = 0;
  inventorySession.graveExitWarningAcknowledged = false;
  inventorySession.portal = null;
  inventorySession.health = null;
  inventorySession.sessionToken = null;
}
