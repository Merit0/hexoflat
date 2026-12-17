import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { i18n } from '@/i18n';
import type { BoardSnapshot } from '@/services/world/board-snapshot';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { showStepRefusal } from '@/services/hero-movement/land-step';
import { InvalidWorldResponseError } from '@/services/inventory/world-command-result';
import {
  installTravelledWorlds,
  keepStaleAnswer,
  travelOnServer,
} from '@/services/world/served-world';
import { holdsMap } from '@/services/world/held-map';
import { routeToLocation } from '@/services/world/location-navigator';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useWorldMapStore } from '@/stores/world-map-store';

function isStandingOnConnector(board: BoardSnapshot): boolean {
  if (!board.heroCoordinates) return false;
  const position = coordinateKey(board.heroCoordinates);
  return board.cells.some(
    (cell) =>
      cell.kind === 'revealed' && cell.mapConnector && coordinateKey(cell.coordinates) === position,
  );
}

export async function crossAfterConfirmedStep(boardId: string): Promise<void> {
  const board = useWorldMapStore().snapshot;
  if (board?.boardId === boardId && !board.engagement && isStandingOnConnector(board)) {
    await crossExitIfStanding();
  }
}

export function useWorldCellClick(requestEffort: (target: IHexCoordinates) => Promise<void>) {
  const world = useWorldMapStore();
  const hero = useHeroStore();
  let handlingClick = false;

  return async (target: IHexCoordinates): Promise<void> => {
    const board = world.snapshot;
    if (!board?.heroCoordinates) return;
    if (handlingClick || hero.isHeroMoving) {
      useHeroToolStore().setActionMessage(i18n.global.t('moveBlocked.moving'));
      return;
    }
    handlingClick = true;
    try {
      if (
        coordinateKey(board.heroCoordinates) === coordinateKey(target) &&
        isStandingOnConnector(board)
      ) {
        await crossExitIfStanding();
      } else if (await hero.moveHeroTo(target, requestEffort)) {
        await crossAfterConfirmedStep(board.boardId);
      }
    } finally {
      handlingClick = false;
    }
  };
}

export async function crossExitIfStanding(): Promise<boolean> {
  const world = useWorldMapStore();
  const from = world.snapshot?.heroCoordinates;
  const mapId = world.currentMapId;
  if (!mapId || !from) return false;

  const result = await travelOnServer(
    { locationKey: world.currentLocationKey, mapId, from },
    { kind: 'exit' },
  );
  if (!holdsMap(world, mapId)) {
    keepStaleAnswer(result);
    return false;
  }
  if (!result.ok) {
    showStepRefusal(result.code);
    return false;
  }
  const destination = installTravelledWorlds(result);
  if (!destination) throw new InvalidWorldResponseError('Missing travel snapshot');
  world.goToLocation(destination);
  await routeToLocation(destination);
  return true;
}
