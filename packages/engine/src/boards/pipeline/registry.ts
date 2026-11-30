import { formSeekerField, boundsSeekerBorder, gatesSeekerCamp } from './pieces/seeker-field';
import type { ZodType } from 'zod';
import type { StageName } from '../../content/boards/recipe-schema';
import {
  formDrawing,
  gatesDrawing,
  gatesExits,
  objectsDrawing,
  reliefDrawing,
} from './pieces/drawing';
import { boundsVoid, boundsWall } from './pieces/bounds';
import { reliefLake, reliefRidge, reliefSea } from './pieces/relief';
import { checkReachable, checkRequired, checkShape } from './pieces/checks';
import { checkZonesClear } from './pieces/zones-clear';
import { formBlobs } from './pieces/blobs';
import { objectsRules } from './pieces/rules';
import { gatesDescent } from './pieces/descent';
import { gatesEntry } from './pieces/entry';
import { objectsSquads, objectsSquadsV2 } from './pieces/squads';
import { objectsDelveTreasure, objectsDelveTreasureV2 } from './pieces/delve-treasure';
import {
  checkTacticalBudget,
  formHexagon,
  objectsBattleCover,
  reliefBattleFeatures,
} from './pieces/battlefield';
import type { CheckResult, Piece } from './types';

export type PieceRegistry<TResult = void> = Record<string, Piece<unknown, TResult>>;

export const FORM: PieceRegistry = {
  drawing: formDrawing,
  blobs: formBlobs,
  hexagon: formHexagon,
  'seeker-field': formSeekerField,
};
export const RELIEF: PieceRegistry = {
  drawing: reliefDrawing,
  lake: reliefLake,
  ridge: reliefRidge,
  sea: reliefSea,
  'battle-features': reliefBattleFeatures,
};
export const BOUNDS: PieceRegistry = {
  void: boundsVoid,
  wall: boundsWall,
  'seeker-border': boundsSeekerBorder,
};
export const GATES: PieceRegistry = {
  drawing: gatesDrawing,
  entry: gatesEntry,
  descent: gatesDescent,
  exits: gatesExits,
  'seeker-camp': gatesSeekerCamp,
};
export const OBJECTS: PieceRegistry = {
  drawing: objectsDrawing,
  rules: objectsRules,
  'battle-cover': objectsBattleCover,
  squads: objectsSquads,
  'delve-treasure': objectsDelveTreasure,
};
export const CHECKS: PieceRegistry<CheckResult> = {
  reachable: checkReachable,
  shape: checkShape,
  required: checkRequired,
  'tactical-budget': checkTacticalBudget,
  'zones-clear': checkZonesClear,
};

export const BOARD_PIPELINE_V1_STAGES: Readonly<Record<StageName, PieceRegistry<unknown>>> =
  Object.freeze({
    form: Object.freeze({ ...FORM }),
    relief: Object.freeze({ ...RELIEF }),
    bounds: Object.freeze({ ...BOUNDS }),
    gates: Object.freeze({ ...GATES }),
    objects: Object.freeze({ ...OBJECTS }),
    checks: Object.freeze({ ...CHECKS }),
  });

export const BOARD_PIPELINE_V2_STAGES: typeof BOARD_PIPELINE_V1_STAGES = Object.freeze({
  ...BOARD_PIPELINE_V1_STAGES,
  objects: Object.freeze({
    ...BOARD_PIPELINE_V1_STAGES.objects,
    squads: objectsSquadsV2,
    'delve-treasure': objectsDelveTreasureV2,
  }),
});

export const STAGE_REGISTRIES = BOARD_PIPELINE_V2_STAGES;

export interface RegisteredPiece {
  stage: StageName;
  id: string;
  schema: ZodType;
  tableRule: string;
}

export function listRegisteredPieces(): RegisteredPiece[] {
  return (Object.keys(STAGE_REGISTRIES) as StageName[]).flatMap((stage) =>
    Object.entries(STAGE_REGISTRIES[stage]).map(([id, piece]) => ({
      stage,
      id,
      schema: piece.schema,
      tableRule: piece.tableRule,
    })),
  );
}
