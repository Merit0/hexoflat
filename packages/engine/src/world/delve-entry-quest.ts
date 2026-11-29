import type { DomainEvent } from '../commands/types';
import { DELVE_LOCATION, delveProfileOf } from '../content/delves';
import { DELVE_ENTRY_QUESTS, type DelveEntryQuest } from '../content/delves/entry-quest.content';
import { selectDelveEntryQuest } from '../delves/delve-generation';
import type { DelveRecord } from '../delves/delve-record';
import { applyEffectsCommand } from '../effects/apply-effects';
import type { Effect } from '../effects/registry';
import type { HeroState } from '../hero-movement/hero-state';
import { placeMapObject } from '../map/object-placement';
import { objectDestinationAction, objectTransitionRefusal } from '../map/object-transition';
import { cloneWorldField } from '../quests/cloned-field';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { deriveStream } from '../utils/random-seeded';
import type { ServerWorld } from './server-world';

const { DELVE_ENTRY_QUEST, DELVE_DESCENT, CAVE_EXIT, HAND } = HEXOBJECT_KEYS;

export function installDelveEntryQuest(world: ServerWorld, record: DelveRecord): boolean {
  if (!record.levels.some(({ kind, mapId }) => kind === 'entry' && mapId === world.mapId))
    return false;
  if (!world.map.tiles.some(({ hiddenObject }) => hiddenObject?.hexobjectKey === DELVE_DESCENT))
    return false;
  const questId = record.generation
    ? record.generation.entryQuestId
    : selectDelveEntryQuest(delveProfileOf(record.profileId), record.seed);
  if (!questId) return false;
  const marker = world.map.tiles.find(
    ({ hexobject }) => hexobject?.hexobjectKey === DELVE_ENTRY_QUEST,
  );
  if (marker?.hexobject) {
    const bindings = (world.questEntrances ??= {});
    if (Object.values(bindings).includes(marker.hexobject.id)) return false;
    bindings[questId] = marker.hexobject.id;
    return true;
  }
  const up = world.map.tiles.find(({ hexobject }) => hexobject?.hexobjectKey === CAVE_EXIT);
  if (!up) return false;
  const placed = placeMapObject(
    world.map,
    DELVE_ENTRY_QUEST,
    { strategy: 'random-empty', random: deriveStream(record.seed, 'entry-quest-marker') },
    {
      occupied: world.heroCoordinates ? [world.heroCoordinates] : [],
      eligible: (tile) => {
        const distance = hexDistance(tile.coordinates, up.coordinates);
        return distance >= 2 && distance <= 3;
      },
    },
  );
  if (!placed.ok) return false;
  (world.questEntrances ??= {})[questId] = placed.object.id;
  return true;
}

function questMarker(world: ServerWorld, questId: string) {
  const objectId = world.questEntrances?.[questId];
  return world.map.tiles.find(
    ({ hexobject }) => hexobject?.hexobjectKey === DELVE_ENTRY_QUEST && hexobject.id === objectId,
  );
}

export function delveQuestEntranceFor(world: ServerWorld, questId: string) {
  if (world.locationKey !== DELVE_LOCATION || !Object.hasOwn(DELVE_ENTRY_QUESTS, questId))
    return null;
  const marker = questMarker(world, questId);
  const hero = world.heroCoordinates;
  if (!marker || !hero) return null;
  const action = objectDestinationAction(marker.hexobject, 'QUEST');
  if (
    !action ||
    objectTransitionRefusal(marker, hero, !!(world.battle || world.engagement), action, HAND)
  )
    return null;
  const field = cloneWorldField(world, marker.coordinates);
  return { entrance: { field, start: { ...hero } }, delveEntry: DELVE_ENTRY_QUESTS[questId] };
}

export function finishDelveEntryQuest(
  world: ServerWorld,
  hero: HeroState,
  quest: DelveEntryQuest,
  completed: boolean,
): DomainEvent[] {
  const marker = questMarker(world, quest.questId);
  if (!marker) return [];
  const descent = world.map.tiles.find(
    ({ hiddenObject }) => hiddenObject?.hexobjectKey === DELVE_DESCENT,
  );
  const effects: Effect[] = [];
  if (completed) effects.push({ effectId: 'remove-object', target: marker.coordinates });
  for (const effect of (completed ? quest.effectsOnComplete : quest.effectsOnFail) ?? []) {
    const target =
      effect.target === 'descent'
        ? descent?.coordinates
        : effect.target === 'entry-quest'
          ? marker.coordinates
          : effect.target;
    if (!target) continue;
    if (
      !completed &&
      effect.effectId === 'remove-object' &&
      coordinateKey(target) === coordinateKey(marker.coordinates)
    )
      continue;
    if (effect.effectId === 'start-battle') effects.push({ ...effect, target, heroId: hero.id });
    else effects.push({ ...effect, target });
    if (effect.effectId === 'reveal-object' && effect.target === 'descent')
      effects.push({ effectId: 'clear-fog', target });
  }
  const { state, events } = applyEffectsCommand(
    {
      map: world.map,
      heroes: { [hero.id]: hero },
      battle: world.battle ?? undefined,
      engagement: world.engagement ?? undefined,
    },
    { type: 'APPLY_EFFECTS', payload: { effects } },
  );
  world.engagement = state.engagement ?? null;
  if (completed && world.questEntrances) delete world.questEntrances[quest.questId];
  return events;
}
