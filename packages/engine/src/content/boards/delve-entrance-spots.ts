import type { IHexCoordinates } from '../../map/interfaces/hex-tile-config-interface';
import { parseBoardRows } from '../../boards/board-rows';
import { STATIC_DRAWINGS } from '.';
import type { StaticBoardDrawing } from './schemas';

export interface DrawnDelveEntrance {
  locationKey: string;
  hex: IHexCoordinates;
  profileId: string;
}

function entrancesOf(drawing: StaticBoardDrawing): DrawnDelveEntrance[] {
  return parseBoardRows(drawing.rows).flatMap((row, rowIndex) =>
    row.flatMap((symbol, columnIndex) => {
      const profileId = drawing.legend[symbol]?.overrides?.delveProfileId;
      return typeof profileId === 'string'
        ? [{ locationKey: drawing.id, hex: { columnIndex, rowIndex }, profileId }]
        : [];
    }),
  );
}

const DRAWN_DELVE_ENTRANCES: readonly DrawnDelveEntrance[] = STATIC_DRAWINGS.flatMap(entrancesOf);

export function drawnDelveEntrances(locationKey?: string): readonly DrawnDelveEntrance[] {
  return locationKey === undefined
    ? DRAWN_DELVE_ENTRANCES
    : DRAWN_DELVE_ENTRANCES.filter((entrance) => entrance.locationKey === locationKey);
}
