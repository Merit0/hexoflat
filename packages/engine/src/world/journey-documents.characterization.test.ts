import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../utils/hash/sha256';
import { JOURNEY_SCENARIOS } from './journey-scenarios-test-setup';
import { serializeWorld } from './server-world';
import { serializeWorldDocument } from './static-board-document';

const bytesOf = (value: unknown) => sha256Hex(JSON.stringify(value));

describe('REQ-JR-01 board documents after every board change keep their bytes', () => {
  for (const { name, play } of JOURNEY_SCENARIOS)
    it(`REQ-JR-01 documents ${name}`, () => {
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
