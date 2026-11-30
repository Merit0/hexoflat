import { shallowRef } from 'vue';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import type { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import { objectActionDestination } from '@hexoflat/engine/map/object-transition';
import { DELVE_LOCATION } from '@hexoflat/engine/content/delves/index';
import { delveEntranceAt } from '@/services/delves/delve-projection';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';

export interface DelveEntryQuestion {
  will: number;
  recommended: number;
}

export const delveEntryQuestion = shallowRef<DelveEntryQuestion | null>(null);
let answer: ((enter: boolean) => void) | null = null;

export function answerDelveEntry(enter: boolean): void {
  const resolve = answer;
  answer = null;
  delveEntryQuestion.value = null;
  resolve?.(enter);
}

function ask(question: DelveEntryQuestion): Promise<boolean> {
  answerDelveEntry(false);
  delveEntryQuestion.value = question;
  return new Promise((resolve) => {
    answer = resolve;
  });
}

export function confirmDelveEntry(
  tile: HexTileModel,
  actionType: EHexActionType,
): Promise<boolean> {
  const destination = objectActionDestination(tile.hexobject, actionType);
  if (destination?.type !== 'WORLD' || destination.locationKey !== DELVE_LOCATION) {
    return Promise.resolve(true);
  }
  const entrance = delveEntranceAt(useWorldMapStore().currentLocationKey, tile.coordinates);
  const will = useHeroStore().knowledge?.current ?? 0;
  if (
    !entrance ||
    entrance.blocked ||
    entrance.status === 'CLOSED' ||
    will >= entrance.recommendedCapacity
  ) {
    return Promise.resolve(true);
  }
  return ask({ will, recommended: entrance.recommendedCapacity });
}
