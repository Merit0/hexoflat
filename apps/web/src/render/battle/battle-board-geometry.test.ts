import { describe, expect, it } from 'vitest';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import {
  battleBoardMapId,
  battleFieldLooks,
  capableTokens,
} from '@hexoflat/engine/battle/battle-field';
import { battlefieldSeed, generateBattlefield } from '@hexoflat/engine/battle/battlefield';
import { deployBattle } from '@hexoflat/engine/battle/battlefield-setup';
import { hero } from '@hexoflat/engine/battle/battle-test-setup';
import { BATTLE_CENTRE, battleCentreOffset } from '@hexoflat/engine/battle/hex-battle-geom';
import { parseCoordinateKey } from '@hexoflat/engine/boards/board-cell-map';
import { participantName } from '@hexoflat/engine/boards/token-ids-test-setup';
import {
  HEX_WORLD_HEIGHT,
  HEX_WORLD_WIDTH,
  fitAtReferenceZoom,
  frameWorldRect,
  worldToScreen,
  type BoardCamera,
} from '@/render/board-camera';
import { battleAreaWorldRect, battleHexWorldPosition } from './battle-board-geometry';

const SEEDS = ['render-0', 'render-1', 'render-2', 'render-3', 'render-4'];
const PANES = [
  { width: 1280, height: 720 },
  { width: 390, height: 700 },
];
const REFERENCES = [null, { width: 18, height: 17 }];

function label(hex: IHexCoordinates): string {
  const offset = battleCentreOffset(hex);
  return `<${offset.q}|${offset.r}>`;
}

function screenCentre(camera: BoardCamera, hex: IHexCoordinates): string {
  const { x, y } = battleHexWorldPosition(hex);
  const point = worldToScreen(camera, { x: x + HEX_WORLD_WIDTH / 2, y: y + HEX_WORLD_HEIGHT / 2 });
  return `${point.x.toFixed(2)},${point.y.toFixed(2)}`;
}

function renderedScene(seed: string) {
  const field = generateBattlefield('crypt', battlefieldSeed(seed, 0), battleBoardMapId(seed));
  const { setup } = deployBattle({
    battleId: seed,
    field,
    heroes: [hero(BATTLE_CENTRE, { id: 'hero' })],
    members: ['skeleton-warrior', 'skeleton-archer'],
    direction: { x: -1, y: 0 },
    ambush: false,
  });
  const views = [];
  for (const pane of PANES) {
    for (const reference of REFERENCES) {
      const camera = fitAtReferenceZoom({
        frameRect: battleAreaWorldRect('crypt'),
        referenceRect: reference ? frameWorldRect(reference) : null,
        pane,
      });
      views.push({
        pane,
        reference,
        zoom: camera.zoom.toFixed(4),
        hexes: Object.entries(battleFieldLooks(field.field))
          .map(([key, terrain]) => {
            const hex = parseCoordinateKey(key);
            return `${label(hex)} ${terrain} ${screenCentre(camera, hex)}`;
          })
          .sort(),
        boulders: capableTokens(field.field, 'pushable').map(
          (b) => `${label(b.at)} ${screenCentre(camera, b.at)}`,
        ),
        creatures: setup.creatures.map(
          (c) => `${participantName(c)} ${label(c.pos)} ${screenCentre(camera, c.pos)}`,
        ),
      });
    }
  }
  return views;
}

describe('REQ-BT-08 battle board renders the same hexes and positions', () => {
  it.skip.each(SEEDS)(
    'REQ-BT-08 seed %s draws every hex and creature at the same screen point @needs-tokens:squads',
    (seed) => {
      expect(renderedScene(seed)).toMatchSnapshot();
    },
  );
});
