import { assertDrawingDimension } from '../board-setup/board-dimension';
import { describe, expect, it } from 'vitest';
import { CAMPING_BOARD } from '../content/boards/static/camping';
import { SKILLS, skillDefinitionSchema } from '../skills/skill-content';
import { EDimension } from './dimensions';
import { returnPortalConnects } from './world-connections';
import { transitionContractOf } from '../map/transition-contract-of';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { boardRoleOf } from '../registry/location-key';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { fixtureTokenId } from '../world/token-ids-test-setup';

function gateWorksOn(location: string, key: THexobjectKey): boolean {
  const gate = HexObjectFactory.create(fixtureTokenId(key, { columnIndex: 0, rowIndex: 0 }), key);
  const role = boardRoleOf(location);
  return !!role && !!transitionContractOf(gate)?.from.includes(role);
}

describe('authored world relations', () => {
  it('refuses a drawing attached to a recipe of another dimension', () => {
    expect(() =>
      assertDrawingDimension({ id: 'camping', dimension: EDimension.HEAVEN }, CAMPING_BOARD),
    ).toThrow(/recipe:camping: draw camping in heaven; drawing belongs to earth/);
  });

  it('assigns the existing skill schools to their dimensions', () => {
    const owners = {
      angelic: EDimension.HEAVEN,
      bionic: EDimension.EARTH,
      demonic: EDimension.UNDERWORLD,
    };
    for (const skill of Object.values(SKILLS)) {
      expect(skillDefinitionSchema.safeParse(skill).success).toBe(true);
      expect(skill.dimension).toBe(owners[skill.branch]);
      for (const id of skill.requires) expect(SKILLS[id]).toBeDefined();
    }
  });

  it('allows only the authored gates and return portal endpoints', () => {
    expect(gateWorksOn('silesia', 'cave-entrance')).toBe(true);
    expect(gateWorksOn('cave', 'cave-exit')).toBe(true);
    expect(gateWorksOn('camping', 'cave-entrance')).toBe(false);
    expect(gateWorksOn('cave', 'camping-entrance')).toBe(false);
    expect(returnPortalConnects('cave')).toBe(true);
    expect(returnPortalConnects('silesia-north')).toBe(true);
    expect(returnPortalConnects('silesia-south')).toBe(true);
    expect(returnPortalConnects('camping')).toBe(false);
  });
});
