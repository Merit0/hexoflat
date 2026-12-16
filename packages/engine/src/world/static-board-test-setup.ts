import { emptyProgressState, type ProgressState } from '../aggregates/progress-state';
import { EHexActionType } from '../enums/hex-action-type';
import { grantToDraft } from '../inventory/apply-stock';
import { emptyInventoryState, mintItem, type InventoryState } from '../inventory/inventory-state';
import { testItemToken } from '../tokens/item-token-test-setup';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { revealHeroSight } from '../map/hero-fog';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { ALL_QUEST_DEFINITIONS } from '../quests/all-quests';
import { catalogueOf } from '../quests/quests.content';
import { installQuestEntrances } from '../quests/world-entrances';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { openPortalWorld } from './portal-world';
import { type ServerWorld } from './server-world';
import { actWorld, stepWorld, tickWorld, type WorldOutcome, type WorldRun } from './world-commands';
import { applyWorldFixture } from './world-fixtures';
import { testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';

const HERO = 'hero-s3';
const DAY = 24 * 60 * 60 * 1000;

export const STATIC_BOARDS: readonly LocationKey[] = [
  'camping',
  'silesia',
  'silesia-north',
  'silesia-west',
  'silesia-east',
  'silesia-south',
];

export interface Session {
  world: ServerWorld;
  progress: ProgressState;
  inventory: InventoryState;
  now: number;
  log: string[];
}

function startingInventory(): InventoryState {
  const draft = { current: emptyInventoryState(HERO), events: [] as never[] };
  grantToDraft(draft, HEXOBJECT_KEYS.RETURN_SCROLL, 2, 'dev');
  const inventory = draft.current;
  for (const [slot, key] of [
    ['weapon', HEXOBJECT_KEYS.AXE],
    ['shield', HEXOBJECT_KEYS.PICKAXE],
  ] as const) {
    inventory.equip[slot] = {
      ...mintItem(inventory, key, 1),
      token: testItemToken(HERO, slot, key)!,
    };
  }
  return inventory;
}

function runOf(session: Session): WorldRun {
  const { world, progress, inventory, now } = session;
  return { world, progress, inventory, heroId: HERO, now };
}

function commit(session: Session, label: string, outcome: WorldOutcome): boolean {
  session.log.push(`${label}: ${outcome.ok ? 'applied' : outcome.code}`);
  if (!outcome.ok) return false;
  session.world = outcome.world;
  session.progress = outcome.progress;
  session.inventory = outcome.inventory;
  return true;
}

const tileAt = (world: ServerWorld, at: IHexCoordinates) =>
  world.map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(at));

const standable = (world: ServerWorld, tile: HexTileModel | undefined): tile is HexTileModel =>
  !!tile &&
  !tile.exit &&
  tokenIdOn(world.map, tile) === null &&
  !tile.movementBlocked &&
  tile.terrain === 'ground';

function standBeside(session: Session, key: THexobjectKey, skip = 0): IHexCoordinates | null {
  const { world } = session;
  const targets = world.map.tiles.filter((tile) => tokenOn(world.map, tile)?.hexobjectKey === key);
  for (const target of targets.slice(skip)) {
    const stand = getHexNeighbors(target.coordinates)
      .map((hex) => tileAt(world, hex))
      .find((tile) => standable(world, tile));
    if (!stand) continue;
    teleportHero(world, { ...stand.coordinates });
    if (session.progress.presence)
      session.progress.presence = {
        ...session.progress.presence,
        coordinates: { ...stand.coordinates },
      };
    revealHeroSight(world.map, stand.coordinates, NO_GEAR);
    return { ...target.coordinates };
  }
  return null;
}

function act(
  session: Session,
  label: string,
  at: IHexCoordinates,
  type: EHexActionType,
  tool: string,
) {
  const started = commit(
    session,
    `${label} start`,
    actWorld(runOf(session), {
      heroId: HERO,
      coordinates: at,
      actionType: type,
      toolKey: tool,
      now: session.now,
    }),
  );
  if (!started) return;
  session.now += 60_000;
  commit(session, `${label} finish`, tickWorld(runOf(session)));
}

function stepAside(session: Session, label: string) {
  const { world } = session;
  const target = getHexNeighbors(world.heroCoordinates!).find((hex) => {
    const tile = tileAt(world, hex);
    return standable(world, tile) && tile.isRevealed;
  });
  if (target) commit(session, label, stepWorld(runOf(session), target));
}

function placeQuestEntrance(session: Session) {
  const catalogue = catalogueOf(
    ALL_QUEST_DEFINITIONS.map((quest) =>
      quest.id === 'seeker-1' && quest.mapObjectPlacement
        ? {
            ...quest,
            locations: [...quest.locations, session.world.locationKey],
            mapObjectPlacement: {
              ...quest.mapObjectPlacement,
              targetMap: session.world.locationKey,
            },
          }
        : quest,
    ),
  );
  session.progress.quests.active.push({ questId: 'seeker-1', progress: 0, state: 'active' });
  session.log.push(
    `quest entrance: ${installQuestEntrances(session.world, session.progress, catalogue)}`,
  );
}

export function playStaticBoard(locationKey: LocationKey): Session {
  const world = createServerWorld(
    locationKey,
    `${locationKey}-map`,
    'seed',
    HERO,
    NO_GEAR,
    testGame(),
  );
  const progress = emptyProgressState(HERO);
  progress.knowledge.skills = { a_crest: 1, a_teleport: 6 };
  progress.presence = {
    locationKey,
    mapId: world.mapId,
    coordinates: { ...world.heroCoordinates! },
  };
  const session: Session = { world, progress, inventory: startingInventory(), now: 1_000, log: [] };

  stepAside(session, 'first step');
  const firstTree = standBeside(session, HEXOBJECT_KEYS.TREE);
  if (firstTree) act(session, 'cut tree', firstTree, EHexActionType.CUT, HEXOBJECT_KEYS.AXE);
  session.now += DAY;
  commit(session, 'regrowth tick', tickWorld(runOf(session)));
  if (firstTree) {
    const regrown = tileAt(session.world, firstTree);
    session.log.push(
      `regrown: ${(regrown ? tokenOn(session.world.map, regrown) : undefined)?.hexobjectKey}`,
    );
  }
  const secondTree = standBeside(session, HEXOBJECT_KEYS.TREE, 1);
  if (secondTree) act(session, 'cut tree', secondTree, EHexActionType.CUT, HEXOBJECT_KEYS.AXE);
  const rock = standBeside(session, HEXOBJECT_KEYS.ROCK);
  if (rock) act(session, 'mine rock', rock, EHexActionType.MINE, HEXOBJECT_KEYS.PICKAXE);
  const chest = standBeside(session, HEXOBJECT_KEYS.CHEST);
  if (chest) act(session, 'open chest', chest, EHexActionType.OPEN, HEXOBJECT_KEYS.HAND);
  stepAside(session, 'step');
  const bottle = applyWorldFixture(session.world, {
    kind: 'place-hexobject',
    key: HEXOBJECT_KEYS.HEALTH_BOTTLE,
  });
  if (bottle)
    act(session, 'take bottle', bottle.coordinates, EHexActionType.TAKE, HEXOBJECT_KEYS.HAND);
  session.log.push(
    `kept bottle: ${!!applyWorldFixture(session.world, { kind: 'place-hexobject', key: HEXOBJECT_KEYS.HEALTH_BOTTLE })}`,
  );
  const portalAt = getHexNeighbors(session.world.heroCoordinates!).find((hex) =>
    standable(session.world, tileAt(session.world, hex)),
  );
  if (portalAt) commit(session, 'open portal', openPortalWorld(runOf(session), portalAt));
  placeQuestEntrance(session);
  stepAside(session, 'last step');
  return session;
}
