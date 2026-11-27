import { buildStaticBoard } from '../boards/build-static-board';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { EHexActionType } from '../enums/hex-action-type';
import { KNOWLEDGE_RULES } from '../knowledge/math';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import {
  arrivalTiles,
  budgetBoard,
  budgetObject,
  nominalActionWill,
  shortestBudgetRoute,
} from './delve-will-budget';

const { CAMPING_ENTRANCE, HOMELAND_GATE, CAVE_ENTRANCE, CAVE_EXIT } = HEXOBJECT_KEYS;

export function measureDelveRetreats() {
  const { map } = buildStaticBoard(SILESIA_BOARD);
  const board = budgetBoard(map);
  const camp = arrivalTiles(board, budgetObject(map, CAMPING_ENTRANCE));
  const gateWill = [HOMELAND_GATE, CAVE_ENTRANCE, CAVE_EXIT, CAMPING_ENTRANCE].reduce(
    (will, key) => will + nominalActionWill(key, EHexActionType.ENTER),
    0,
  );
  return drawnDelveEntrances('silesia').map(({ profileId, hex }) => {
    const entrance = map.tiles.find(
      ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(hex),
    );
    if (!entrance) throw new Error(`Missing drawn delve entrance for ${profileId}`);
    const beside = arrivalTiles(board, entrance);
    if (!camp.length || !beside.length) throw new Error(`Walled-in gate for ${profileId}`);
    const out = Math.max(
      ...camp.map((tile) => shortestBudgetRoute(board, tile, beside)?.steps ?? Infinity),
    );
    const back = Math.max(
      ...beside.map((tile) => shortestBudgetRoute(board, tile, camp)?.steps ?? Infinity),
    );
    return { profileId, hex, will: (out + back) * KNOWLEDGE_RULES.worldStepCost + gateWill };
  });
}
