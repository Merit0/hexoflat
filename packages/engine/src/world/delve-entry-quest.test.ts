import { expect, it } from 'vitest';
import { buildHero } from '../commands/command-test-context';
import { DelveEntryQuestSchema } from '../content/delves/entry-quest.content';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { asSquad } from '../squads/squad-state';
import {
  delveQuestEntranceFor,
  finishDelveEntryQuest,
  installDelveEntryQuest,
} from './delve-entry-quest';
import { HERO, inside, standBeside } from './delve-world-test-setup';

const { DELVE_DESCENT, DELVE_ENTRY_QUEST, LONE_SKELETON } = HEXOBJECT_KEYS;

function legacyEntry() {
  const fixture = inside();
  const { run, gate } = fixture;
  const record = run.progress.delves!.records[gate.id];
  record.generation = { ...record.generation!, entryPuzzle: undefined, entryQuestId: 'seeker-1' };
  delete run.world.entryPuzzle;
  for (const tile of run.world.map.tiles) tile.secretPathNumber = undefined;
  expect(installDelveEntryQuest(run.world, record)).toBe(true);
  return fixture;
}

it('a legacy saved entry quest opens the descent and can start a scripted battle on the quest hex', () => {
  const { run } = legacyEntry();
  const { world } = run;
  const questId = Object.keys(world.questEntrances!)[0];
  const marker = standBeside(world, DELVE_ENTRY_QUEST);
  expect(delveQuestEntranceFor(world, questId)?.entrance.start).toEqual(world.heroCoordinates);
  expect(delveQuestEntranceFor(world, 'forged')).toBeNull();
  expect(world.engagement).toBeNull();
  expect(world.map.tiles.some(({ hexobject }) => asSquad(hexobject))).toBe(false);
  const quest = DelveEntryQuestSchema.parse({
    questId,
    effectsOnComplete: [
      { effectId: 'reveal-object', target: 'descent' },
      { effectId: 'start-battle', target: 'entry-quest', squad: LONE_SKELETON },
    ],
  });
  const hero = buildHero({ id: HERO, coordinates: world.heroCoordinates! });
  const events = finishDelveEntryQuest(world, hero, quest, true);
  expect(events.map(({ type }) => type)).toContain('BATTLE_REQUESTED');
  const squad = world.map.tiles.find(({ hexobject }) => hexobject?.hexobjectKey === LONE_SKELETON);
  expect(squad?.coordinates).toEqual(marker);
  expect(world.engagement?.squadIds).toEqual([squad?.hexobject?.id]);
  expect(
    world.map.tiles.find(({ hexobject }) => hexobject?.hexobjectKey === DELVE_DESCENT),
  ).toMatchObject({ isRevealed: true, hiddenObject: null });
});

it('adds an entry quest to a saved hidden descent once, preserving the existing descent hex', () => {
  const { run, gate } = legacyEntry();
  const record = run.progress.delves!.records[gate.id];
  const marker = run.world.map.tiles.find(
    ({ hexobject }) => hexobject?.hexobjectKey === DELVE_ENTRY_QUEST,
  )!;
  const descent = run.world.map.tiles.find(
    ({ hiddenObject }) => hiddenObject?.hexobjectKey === DELVE_DESCENT,
  )!;
  const storedDescent = descent.hiddenObject;
  marker.hexobject = null;
  run.world.questEntrances = {};
  expect(installDelveEntryQuest(run.world, record)).toBe(true);
  expect(installDelveEntryQuest(run.world, record)).toBe(false);
  expect(
    run.world.map.tiles.filter(({ hexobject }) => hexobject?.hexobjectKey === DELVE_ENTRY_QUEST),
  ).toHaveLength(1);
  expect(descent.hiddenObject).toBe(storedDescent);
});
