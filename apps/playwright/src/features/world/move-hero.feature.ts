import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import { tokenCoordinates, type MapToken } from '@config/test-data';
import type { TestHexCoordinates } from '@framework/test-api';
import type { TestHeroPlace } from '@web-test-api';

export class MoveHeroFeature extends BaseFeature {
  private readonly campingMap = new CampingMapPage();

  async readPosition(): Promise<TestHexCoordinates> {
    return this.step('Read the hero position', () =>
      this.campingMap.hexBoard.requireHeroCoordinates(),
    );
  }

  async readPlace(): Promise<TestHeroPlace> {
    return this.step('Read the board and the hex of the hero', () =>
      this.campingMap.hexBoard.readHeroPlace(),
    );
  }

  async readExploredCells(): Promise<TestHexCoordinates[]> {
    return this.step('Read the explored hexes of the board', () =>
      this.campingMap.hexBoard.readExploredCells(),
    );
  }

  async readSteps(): Promise<number> {
    return this.step('Open the Path tab and read the steps counter', async () => {
      await this.campingMap.heroBoardPanel.clickTab('hero');
      return this.campingMap.heroBoardPanel.readSteps();
    });
  }

  async chooseStep(): Promise<TestHexCoordinates> {
    return this.step('Choose a free hex beside the hero', () =>
      this.campingMap.effortStep.findStep(),
    );
  }

  async stepTo(target: TestHexCoordinates): Promise<void> {
    await this.step(`Step to (${target.columnIndex}, ${target.rowIndex})`, () =>
      this.campingMap.hexBoard.stepTo(target),
    );
  }

  async explore(steps: number): Promise<void> {
    await this.step(`Walk ${steps} hexes into the unexplored part of the board`, async () => {
      for (let step = 0; step < steps; step += 1) {
        await this.stepTo(await this.campingMap.hexBoard.requireExploringStep());
      }
    });
  }

  async moveOneStep(): Promise<TestHexCoordinates> {
    return this.step('Move the hero one hex', () => this.campingMap.hexBoard.moveOneStep());
  }

  async moveSteps(count: number): Promise<TestHexCoordinates> {
    return this.step(`Move the hero ${count} hexes`, async () => {
      let position = await this.campingMap.hexBoard.requireHeroCoordinates();
      for (let step = 0; step < count; step += 1) {
        position = await this.campingMap.hexBoard.moveOneStep();
      }
      return position;
    });
  }

  async stepAwayFrom(token: MapToken): Promise<TestHexCoordinates> {
    return this.step(`Step the hero one hex away from "${token}"`, () =>
      this.campingMap.hexBoard.stepAwayFrom(tokenCoordinates(token)),
    );
  }

  async moveAwayFrom(token: MapToken): Promise<void> {
    await this.step(`Walk the hero away from "${token}" until it is out of reach`, () =>
      this.campingMap.hexBoard.moveAwayFrom(tokenCoordinates(token)),
    );
  }

  async moveAdjacentTo(token: MapToken): Promise<void> {
    await this.step(`Walk the hero next to "${token}"`, () =>
      this.campingMap.hexBoard.moveAdjacentTo(tokenCoordinates(token)),
    );
  }
}
