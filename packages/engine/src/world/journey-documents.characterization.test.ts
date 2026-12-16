import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../utils/hash/sha256';
import { JOURNEY_SCENARIOS } from './journey-scenarios-test-setup';
import { serializeWorld } from './server-world';
import { serializeWorldDocument } from './static-board-document';
import { openBoard } from './open-board';
import { createServerWorld } from './hero-presence-test-setup';
import { testGame } from './game-boards-test-setup';

const bytesOf = (value: unknown) => sha256Hex(JSON.stringify(value));

describe('REQ-JR-01 board documents after every board change keep their bytes', () => {
  for (const { name, play } of JOURNEY_SCENARIOS)
    it.skip(`REQ-JR-01 documents ${name}`, () => {
      const { table } = play();
      const documents = [...table.docs.values()]
        .sort((a, b) => a.mapId.localeCompare(b.mapId))
        .map((world) => ({
          mapId: world.mapId,
          heroCoordinates: world.heroCoordinates,
          document: bytesOf(serializeWorldDocument(world)),
        }));
      expect({
        documents,
        projection: bytesOf(serializeWorld(table.run.world)),
      }).toMatchSnapshot();
    });
});

it.skip.each([
  ['camping', 'static-board-field'],
  ['cave', 'board-field'],
] as const)('REQ-SAVE-01 %s keeps its %s document after re-saving', (location, format) => {
  const heroId = 'save-hero';
  const sight = { equip: {} };
  const world = createServerWorld(location, 'save-map', 'save-seed', heroId, sight, testGame());
  const stored = JSON.parse(JSON.stringify(serializeWorldDocument(world))) as unknown;
  expect(stored).toMatchObject({ format });
  const loaded = openBoard(
    { kind: 'STORED', document: stored, now: 0 },
    { heroId, sight, game: testGame() },
  );
  expect(JSON.parse(JSON.stringify(serializeWorldDocument(loaded)))).toEqual(stored);
});
