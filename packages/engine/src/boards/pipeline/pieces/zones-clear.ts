import { z } from 'zod';
import { isSquadKey } from '../../../content/squad-keys';
import { squadSees, squadKeyVisionRange } from '../../../squads/squad-vision';
import { parseCoordinateKey } from '../../board-cell-map';
import { protectedGateHexes } from '../protected-gate-hexes';
import type { CheckResult, Piece } from '../types';
import { findEntryCoord } from './rules';

const ZonesClearParams = z.object({ kind: z.literal('zones-clear') });

export const checkZonesClear: Piece<z.infer<typeof ZonesClearParams>, CheckResult> = {
  id: 'zones-clear',
  schema: ZonesClearParams,
  tableRule:
    'Keep all squad zones clear of the way up, the hexes where heroes can arrive and the way down.',
  run(draft) {
    const up = findEntryCoord(draft);
    if (!up) return { ok: false, reason: 'board has no way up' };
    const protectedHexes = protectedGateHexes(draft, up);

    for (const [key, cell] of draft.cellMap.entries()) {
      const squad = cell.hexobject?.hexobjectKey;
      if (!squad || !isSquadKey(squad)) continue;
      const range = squadKeyVisionRange(squad);
      const at = parseCoordinateKey(key);
      if (protectedHexes.some((protectedHex) => squadSees(at, range, protectedHex))) {
        return { ok: false, reason: `${squad} at ${key} watches an arrival or a gate` };
      }
    }
    return { ok: true };
  },
};
