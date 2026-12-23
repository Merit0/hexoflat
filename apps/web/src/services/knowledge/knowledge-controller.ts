import type { SacrificeOptionId } from '@hexoflat/engine/skills/sacrifice-rules';
import type { SkillId } from '@hexoflat/engine/skills/skill-content';
import type { KnowledgeAction } from '@hexoflat/engine/knowledge/commands';
import type { WillZone } from '@hexoflat/engine/knowledge/will-zone';
import { MapRegistry, type LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import { ensurePresence, sendProgress } from '@/services/inventory/inventory-sync';
import { inventorySession } from '@/services/inventory/inventory-session';

export interface KnowledgeHost {
  locationKey: LocationKey;
  boardId: string;
  isCurrent(): boolean;
}

async function viaServer(host: KnowledgeHost, type: string, payload: Record<string, unknown>) {
  if (!host.isCurrent()) return { state: inventorySession.knowledge, accepted: false };
  const { locationKey, boardId } = host;
  if (!(await ensurePresence({ locationKey, mapId: boardId })) || !host.isCurrent()) {
    return { state: inventorySession.knowledge, accepted: false };
  }
  const result = await sendProgress(type, payload);
  return { state: result.knowledge, accepted: result.ok && host.isCurrent() };
}

export function dispatchKnowledge(host: KnowledgeHost, action: KnowledgeAction) {
  return viaServer(host, 'KNOWLEDGE', { action });
}

export function dispatchSkillSacrifice(
  host: KnowledgeHost,
  skillId: SkillId,
  option: SacrificeOptionId,
) {
  return viaServer(host, 'SACRIFICE_TO_SKILL', { skillId, option });
}

export function dispatchSkillsReset(host: KnowledgeHost) {
  return viaServer(host, 'RESET_SKILLS', {});
}

export async function dispatchDevWillGrant(amount: number) {
  const result = await sendProgress('DEV_GRANT_WILL', { amount });
  return result.knowledge;
}

export function locationWillZone(locationKey: LocationKey): WillZone {
  return MapRegistry.get(locationKey).willZone;
}
