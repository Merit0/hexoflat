import { i18n } from '@/i18n';
import type { QuestBoardRefusal, QuestRefusal } from '@hexoflat/engine/quests/quest-definition';

export function questRefusalText(reason: string): string {
  const t = i18n.global.t;
  if (reason === 'OFFLINE' || reason === 'CONNECTION_LOST') return t('player.connection.offline');
  const known: Record<QuestRefusal | QuestBoardRefusal | 'REVISION_CONFLICT', () => string> = {
    UNKNOWN_QUEST: () => t('quest.refusal.UNKNOWN_QUEST'),
    NOT_AT_BOARD: () => t('quest.refusal.NOT_AT_BOARD'),
    QUEST_ALREADY_ACTIVE: () => t('quest.refusal.QUEST_ALREADY_ACTIVE'),
    REQUIREMENTS_NOT_MET: () => t('quest.refusal.REQUIREMENTS_NOT_MET'),
    QUEST_SLOTS_FULL: () => t('quest.refusal.QUEST_SLOTS_FULL'),
    INSUFFICIENT_WILL: () => t('quest.refusal.INSUFFICIENT_WILL'),
    INSUFFICIENT_ITEMS: () => t('quest.refusal.INSUFFICIENT_ITEMS'),
    NOT_ACTIVE: () => t('quest.refusal.NOT_ACTIVE'),
    NOT_READY: () => t('quest.refusal.NOT_READY'),
    AUTO_TURN_IN: () => t('quest.refusal.AUTO_TURN_IN'),
    BAG_FULL: () => t('quest.refusal.BAG_FULL'),
    NO_INVENTORY: () => t('quest.refusal.NO_INVENTORY'),
    QUEST_OFFER_EXPIRED: () => t('quest.refusal.QUEST_OFFER_EXPIRED'),
    QUEST_OFFER_REQUIRED: () => t('quest.refusal.QUEST_OFFER_EXPIRED'),
    QUEST_BOARD_STALE: () => t('quest.refusal.QUEST_BOARD_STALE'),
    QUEST_BOARD_UNCHANGED: () => t('quest.refusal.QUEST_BOARD_UNCHANGED'),
    QUEST_BOARD_LIMIT: () => t('quest.refusal.QUEST_BOARD_LIMIT'),
    REVISION_CONFLICT: () => t('quest.refusal.QUEST_BOARD_STALE'),
    NO_ROOM_FOR_QUEST_ENTRANCE: () => t('quest.refusal.NO_ROOM_FOR_QUEST_ENTRANCE'),
  };
  return (
    (known as Record<string, (() => string) | undefined>)[reason]?.() ?? t('quest.refusal.OTHER')
  );
}
