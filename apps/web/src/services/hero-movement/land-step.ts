import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { i18n } from '@/i18n';
import { InvalidWorldResponseError } from '@/services/inventory/world-command-result';
import { useGameEventsStore } from '@/stores/game-events-store';

interface SteppingHero {
  hero: { name: string };
  announceAmbush(): void;
}

const { t } = i18n.global;
export function announceConfirmedStep(
  hero: SteppingHero,
  at: Readonly<IHexCoordinates> | null,
  engagement: ClientEngagement | null,
): void {
  if (!at) throw new InvalidWorldResponseError('Missing confirmed step coordinates');
  if (engagement) hero.announceAmbush();
  useGameEventsStore().push(
    hero.hero.name,
    `${t('battle.actionName.move')} [${at.columnIndex}, ${at.rowIndex}]`,
    'INFO',
  );
}
