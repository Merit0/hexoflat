import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { inventorySession } from '@/services/inventory/inventory-session';
import { useGameEventsStore } from '@/stores/game-events-store';
import type { KnowledgeState } from '@hexoflat/engine/knowledge/state';

export interface SteppingHero {
  hero: { name?: string | null };
  knowledge: KnowledgeState | null;
  heroCoordinates: IHexCoordinates | null;
  engageAmbush(engagement: ClientEngagement): void;
}

const BLOCKED_STEP_CODES = ['BLOCKED', 'INVALID_STEP', 'UNREACHABLE', 'NO_WORLD'];

export function isBlockedStep(code: string | undefined): boolean {
  return BLOCKED_STEP_CODES.includes(code ?? '');
}

export function landStep(
  hero: SteppingHero,
  world: { cacheServedWorld(): void },
  hex: IHexCoordinates,
  engagement: ClientEngagement | null,
): void {
  hero.knowledge = inventorySession.knowledge;
  hero.heroCoordinates = { ...hex };
  if (engagement) hero.engageAmbush(engagement);
  world.cacheServedWorld();
}

export function logWalk(hero: SteppingHero, stepsTaken: number): void {
  const at = hero.heroCoordinates;
  useGameEventsStore().push(
    hero.hero.name ?? 'Hero',
    `moved to [${at?.columnIndex}, ${at?.rowIndex}] by ${stepsTaken} step(s)`,
    'INFO',
  );
}
