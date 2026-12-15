import { assertBattleDimensions } from './battle-dimension';
import { z } from 'zod';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { axialToPixelPointy, offsetToAxial, coordinateKey } from '../utils/hex-utils';
import { enemyCreature } from './battle-catalogue';
import type { BattleCreatureView, BattleLayoutInput, BattleSide } from './battle-state';
import type { Battlefield } from './battlefield';
import {
  BATTLE_CENTRE,
  battleCentreOffset,
  battleDistance,
  compareBattleHexes,
} from './hex-battle-geom';
import { parseCoordinateKey } from '../boards/board-cell-map';
import { isTerrainPassable } from '../boards/terrain';
import { battleTokenId, capableTokenAt, type BattleCapability } from './battle-field';
import { placedAt, positionOf } from './participants';

const BLOCKING_DEPLOYMENT: readonly BattleCapability[] = ['blocks', 'hazard', 'pushable'];

export const deploymentRulesSchema = z.object({
  heroZoneMinRing: z.number().int().min(0),
  heroZoneCos: z.number().min(-1).max(1),
  enemyZoneMinRing: z.number().int().min(0),
  enemyZoneCos: z.number().min(-1).max(1),
  ambushRing: z.tuple([z.number().int().min(0), z.number().int().min(0)]),
  ambushCos: z.tuple([z.number().min(-1).max(1), z.number().min(-1).max(1)]),
});
export type DeploymentRules = z.infer<typeof deploymentRulesSchema>;

export const DEPLOYMENT_RULES: DeploymentRules = deploymentRulesSchema.parse({
  heroZoneMinRing: 3,
  heroZoneCos: 0.6,
  enemyZoneMinRing: 2,
  enemyZoneCos: -0.5,
  ambushRing: [2, 3],
  ambushCos: [-0.1, 0.85],
});

export interface Vector {
  x: number;
  y: number;
}

const DEFAULT_APPROACH: Vector = { x: -1, y: 0 };

export function approachDirection(squad: IHexCoordinates, hero: IHexCoordinates): Vector {
  const from = axialToPixelPointy(offsetToAxial(squad), 1);
  const to = axialToPixelPointy(offsetToAxial(hero), 1);
  const x = to.x - from.x;
  const y = to.y - from.y;
  const length = Math.hypot(x, y);
  return length ? { x: x / length, y: y / length } : DEFAULT_APPROACH;
}

export function cosineTo(hex: IHexCoordinates, direction: Vector): number {
  const p = axialToPixelPointy(battleCentreOffset(hex), 1);
  const length = Math.hypot(p.x, p.y);
  return length ? (p.x * direction.x + p.y * direction.y) / length : 0;
}

export interface DeploymentZones {
  heroes: IHexCoordinates[];
  enemies: IHexCoordinates[];
}

function placeable({ field }: Battlefield, hex: IHexCoordinates): boolean {
  const terrain = field.cells[coordinateKey(hex)];
  if (!terrain || !isTerrainPassable(terrain)) return false;
  return BLOCKING_DEPLOYMENT.every((capability) => !capableTokenAt(field, hex, capability));
}

export function deploymentZones(
  field: Battlefield,
  direction: Vector,
  ambush: boolean,
  rules: DeploymentRules = DEPLOYMENT_RULES,
): DeploymentZones {
  const hexes = Object.keys(field.field.cells)
    .map(parseCoordinateKey)
    .filter((hex) => placeable(field, hex));
  const ring = (hex: IHexCoordinates) => battleDistance(hex, BATTLE_CENTRE);
  const cos = (hex: IHexCoordinates) => cosineTo(hex, direction);
  const heroes = hexes.filter(
    (h) => ring(h) >= rules.heroZoneMinRing && cos(h) > rules.heroZoneCos,
  );
  const inHeroZone = new Set(heroes.map(coordinateKey));
  const enemies = ambush
    ? hexes.filter(
        (h) =>
          !inHeroZone.has(coordinateKey(h)) &&
          ring(h) >= rules.ambushRing[0] &&
          ring(h) <= rules.ambushRing[1] &&
          cos(h) >= rules.ambushCos[0] &&
          cos(h) <= rules.ambushCos[1],
      )
    : hexes.filter((h) => ring(h) >= rules.enemyZoneMinRing && cos(h) < rules.enemyZoneCos);
  return { heroes, enemies };
}

function farthestFirst(
  hexes: IHexCoordinates[],
  direction: Vector,
  toward: 1 | -1,
): IHexCoordinates[] {
  return [...hexes].sort(
    (a, b) =>
      battleDistance(b, BATTLE_CENTRE) - battleDistance(a, BATTLE_CENTRE) ||
      toward * (cosineTo(b, direction) - cosineTo(a, direction)) ||
      compareBattleHexes(a, b),
  );
}

function nearestTo(hexes: IHexCoordinates[], anchors: IHexCoordinates[]): IHexCoordinates[] {
  const reach = (hex: IHexCoordinates) => Math.min(...anchors.map((a) => battleDistance(a, hex)));
  return [...hexes].sort((a, b) => reach(a) - reach(b) || compareBattleHexes(a, b));
}

export interface DeploymentInput {
  battleId: string;
  field: Battlefield;
  heroes: BattleCreatureView[];
  members: string[];
  direction: Vector;
  ambush: boolean;
  rules?: DeploymentRules;
}

export interface Deployment {
  setup: BattleLayoutInput;
  zones: DeploymentZones;
}

export function deployBattle(input: DeploymentInput): Deployment {
  const { field, direction, ambush } = input;
  assertBattleDimensions(field, input.members);
  const zones = deploymentZones(field, direction, ambush, input.rules);
  const heroSpots = farthestFirst(zones.heroes, direction, 1);
  const heroes = input.heroes.map((hero, i) => placedAt(hero, heroSpots[i]));
  const taken = new Set(heroes.map((h) => coordinateKey(positionOf({ creatures: heroes }, h))));
  const enemyOrder = ambush
    ? nearestTo(
        zones.enemies,
        heroes.map((h) => positionOf({ creatures: heroes }, h)),
      )
    : farthestFirst(zones.enemies, direction, -1);
  const free = enemyOrder.filter((hex) => !taken.has(coordinateKey(hex)));
  if (heroSpots.length < heroes.length || free.length < input.members.length) {
    throw new Error(`battlefield ${field.seed}: deployment zone too small`);
  }
  const enemies = input.members.map((kind, i) =>
    enemyCreature(kind, battleTokenId(input.battleId, i + 1), free[i]),
  );
  const advantage: BattleSide = ambush ? 'enemies' : 'heroes';
  return {
    zones,
    setup: {
      id: input.battleId,
      seed: field.seed,
      field: field.field,
      creatures: [...heroes, ...enemies],
      advantage,
    },
  };
}
