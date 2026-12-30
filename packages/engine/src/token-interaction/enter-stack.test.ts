import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runOf, snapshotOf } from '../chests/chest-test-setup';
import { contentKey } from '../content/content-keys';
import type * as ContentMap from '../content/content-map';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { parseCoordinateKey } from '../utils/hex-utils';
import { projectWorldSnapshot, revealedTokensOf } from '../world/client-projection';
import { HARVESTED_ITEM_KINDS, PORTAL_KINDS } from '../world/enabled-token-kinds';
import { exploreCells } from '../world/exploration-test-setup';
import { croupierOf, type GameBoards } from '../world/game-boards';
import { testGameOfKinds } from '../world/game-boards-test-setup';
import { heroCellOf } from '../world/hero-presence';
import { createServerWorldWithoutHero, teleportHero } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { clientWorldSnapshotSchema, type ServerWorld } from '../world/server-world';
import { tokenCellOf, tokenOnBoard } from '../world/token-commands';
import { withTokensLaidOut } from '../world/token-layout';
import type { TravelOutcome, TravelRun } from '../world/travel-types';
import { enterTarget } from './enter-effects';
import { interact } from './interact';

vi.mock('../content/content-map', async (importOriginal) => {
  const { CONTENT, ...rest } = await importOriginal<typeof ContentMap>();
  const gate = {
    ...CONTENT['camping-entrance'],
    hexobjectKey: 'stacked-gate',
    stack: { max: 3 },
    actions: { ENTER: { label: 'Enter', willCost: 3 } },
  };
  return { ...rest, CONTENT: { ...CONTENT, 'stacked-gate': gate } };
});

const HERO = 'hero-1';
const HAND = `${HERO}:hand:weapon`;
const AT = parseCoordinateKey('4:4');
const BESIDE = parseCoordinateKey('3:4');
const TO_CAMP = 'gate-to-camp';
const TO_HEAVEN = 'gate-to-heaven';
const KIND = contentKey('stacked-gate');

let game: GameBoards;
let camp: ServerWorld;
let silesia: ServerWorld;

const opened = (key: 'camping' | 'silesia') =>
  withTokensLaidOut(createServerWorldWithoutHero(key, key, 'seed', HERO, NO_GEAR, game), 'DRAWN');

function stackGate(id: string, transitionBoard: string): void {
  const gate = HexObjectFactory.create(id, KIND, { transitionBoard });
  expect(croupierOf(silesia.map).placeToken(silesia.map, AT, gate)).toEqual({ kind: 'PLACED' });
}

beforeEach(() => {
  game = testGameOfKinds('hero', 'boulder', ...HARVESTED_ITEM_KINDS, ...PORTAL_KINDS, KIND);
  camp = opened('camping');
  silesia = opened('silesia');
  teleportHero(silesia, BESIDE);
  exploreCells(silesia.map, AT);
  stackGate(TO_CAMP, 'camping');
  stackGate(TO_HEAVEN, 'aurora');
});

function travelRun(): TravelRun {
  return {
    ...runOf(silesia),
    game,
    loadStored: (key) => (key === 'camping' ? camp : null),
    loadById: () => null,
    create: () => {
      throw new Error('no new board in this test');
    },
  };
}

const enter = (run: TravelRun, targetId: string) =>
  interact(run, { toolId: HAND, targetId, action: EHexActionType.ENTER });
const codeOf = (outcome: TravelOutcome) => (outcome.ok ? 'OK' : outcome.code);
const targetOf = (id: string) => ({
  token: tokenOnBoard(silesia.map, id)!,
  cell: tokenCellOf(silesia.map, id)!,
});

describe('REQ-TF-074 a covered token takes no interaction', () => {
  it('REQ-TF-074 the refusal changes nothing and does not turn to the top token', () => {
    const run = travelRun();
    const before = [snapshotOf(silesia), snapshotOf(camp), JSON.stringify(run.progress)];
    game.tokenEvents.drain();

    const refused = enter(run, TO_CAMP);

    expect(refused).toEqual({ ok: false, code: 'TOKEN_COVERED', events: [], effects: [] });
    expect([snapshotOf(silesia), snapshotOf(camp), JSON.stringify(run.progress)]).toEqual(before);
    expect(game.tokenEvents.drain()).toEqual([]);
  });

  it('REQ-TF-074 a top boulder has no action and a covered boulder is refused as covered', () => {
    const boulder = (id: string) => HexObjectFactory.create(id, 'boulder');
    const at = parseCoordinateKey('3:3');
    for (const id of ['low', 'high'])
      croupierOf(silesia.map).placeToken(silesia.map, at, boulder(id));
    exploreCells(silesia.map, at);

    expect(['low', 'high'].map((id) => codeOf(enter(travelRun(), id)))).toEqual([
      'TOKEN_COVERED',
      'INVALID_ACTION',
    ]);
  });

  it('REQ-TF-074 REQ-TF-076 the next gate opens after the top one is removed', () => {
    expect(codeOf(enter(travelRun(), TO_CAMP))).toBe('TOKEN_COVERED');
    croupierOf(silesia.map).removeToken(silesia.map, TO_HEAVEN);
    const run = travelRun();
    const { current } = run.progress.knowledge;

    expect(codeOf(enter(run, TO_HEAVEN))).toBe('HIDDEN');
    const outcome = enter(run, TO_CAMP);

    if (!outcome.ok) throw new Error(outcome.code);
    expect(outcome.destination.locationKey).toBe('camping');
    expect(outcome.progress.knowledge.current).toBe(current - 3);
    expect(heroCellOf(camp)).not.toBeNull();
  });
});

describe('REQ-TF-075 TF-F07 the route, the price and the effect read one token', () => {
  it('REQ-TF-075 the top gate is judged by its own target board', () => {
    const run = travelRun();
    const { current } = run.progress.knowledge;

    expect(codeOf(enter(run, TO_HEAVEN))).toBe('DIMENSION_RELATION_FORBIDDEN');
    expect(run.progress.knowledge.current).toBe(current);
  });

  it('REQ-TF-075 the effect follows the given token, not the token on top of the cell', () => {
    const outcome = enterTarget(travelRun(), BESIDE, targetOf(TO_CAMP));

    if (!outcome.ok) throw new Error(outcome.code);
    expect(outcome.destination.locationKey).toBe('camping');
  });
});

describe('REQ-TF-079 the snapshot of a stack', () => {
  const views = () => {
    const { tokens } = clientWorldSnapshotSchema.parse(
      JSON.parse(JSON.stringify(projectWorldSnapshot(silesia, 'PLAYER', []))),
    );
    return tokens.filter(({ kind }) => kind === KIND);
  };

  it('REQ-TF-079 names every open token in order and offers actions only on the top', () => {
    const [covered, top, ...rest] = views();
    const place = { kind: KIND, coordinates: AT };

    expect(rest).toEqual([]);
    expect(covered).toEqual({ id: TO_CAMP, ...place, options: [] });
    expect(top).toMatchObject({ id: TO_HEAVEN, ...place });
    expect(top.options.map(({ action }) => action)).toEqual(['ENTER', 'ENTER']);
    const revealed = revealedTokensOf(silesia, [AT], 'PLAYER', { weapon: null, shield: null });
    expect(revealed).toEqual(views());
  });

  it('REQ-TF-079 the removal moves the options to the next token', () => {
    croupierOf(silesia.map).removeToken(silesia.map, TO_HEAVEN);

    expect(views().map(({ id, options }) => [id, options.length])).toEqual([[TO_CAMP, 2]]);
  });

  it('REQ-TF-079 a hidden token under the stack stays private', () => {
    const at = parseCoordinateKey('3:3');
    const { map } = silesia;
    const hidden = { ...HexObjectFactory.create('secret', KIND), concealed: true as const };
    croupierOf(map).placeToken(map, at, hidden);
    croupierOf(map).placeToken(map, at, HexObjectFactory.create('open', KIND));
    exploreCells(map, at);

    const json = JSON.stringify(projectWorldSnapshot(silesia, 'PLAYER', []));

    expect(json).toContain('"open"');
    expect(json).not.toMatch(/secret|concealed|construction|"stack"/);
    expect(codeOf(enter(travelRun(), 'secret'))).toBe('HIDDEN');
  });
});
