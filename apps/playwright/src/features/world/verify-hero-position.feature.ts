import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import type { TestHexCoordinates } from '@framework/test-api';
import type { TestHeroPlace } from '@web-test-api';

export class VerifyHeroPositionFeature extends BaseFeature {
  private readonly campingMap = new CampingMapPage();

  async verifyChanged(previous: TestHexCoordinates): Promise<void> {
    await this.step('Verify the hero left its previous hex', () =>
      this.campingMap.hexBoard.verifyHeroMovedAwayFrom(previous),
    );
  }

  async verifyStandsAt(expected: Partial<TestHeroPlace>): Promise<void> {
    await this.step(`Verify the hero stands at ${JSON.stringify(expected)}`, () =>
      this.campingMap.hexBoard.verifyHeroPlace(expected),
    );
  }

  async verifyExploredCells(expected: TestHexCoordinates[]): Promise<void> {
    await this.step(`Verify exactly ${expected.length} hexes are explored`, () =>
      this.campingMap.hexBoard.verifyExploredCells(expected),
    );
  }
}
