import { coordinateKey } from '@framework/coordinate-key';
import { expect } from '@playwright/test';
import { BaseComponent } from '@framework/base-component';
import type { TestHexCoordinates, TestTerrainHex } from '@web-test-api';

export type ClonedFieldSource = {
  marker: TestHexCoordinates;
  hero: TestHexCoordinates;
  terrain: TestTerrainHex[];
};

function sortTerrain(cells: TestTerrainHex[]): string[] {
  return cells.map(({ hex, terrain }) => `${coordinateKey(hex)} ${terrain}`).sort();
}

export class QuestEntranceComponent extends BaseComponent {
  async readWorldHexSpacing() {
    const box = await this.page.getByTestId('hex-board-canvas').boundingBox();
    if (!box) throw new Error('World canvas is not mounted');
    const spacing = await this.page.evaluate(() => {
      const api = window.__HEXOFLAT_TEST__!;
      return (
        api.getTileFraction({ columnIndex: 1, rowIndex: 0 }).fx -
        api.getTileFraction({ columnIndex: 0, rowIndex: 0 }).fx
      );
    });
    return spacing * box.width;
  }

  async verifyQuestHexSpacing(expected: number) {
    await expect
      .poll(() =>
        this.page.evaluate(() => {
          const api = window.__HEXOFLAT_TEST__!;
          const a = api.getQuestHexPoint(0, 0);
          const b = api.getQuestHexPoint(1, 0);
          return a && b ? b.x - a.x : null;
        }),
      )
      .toBeCloseTo(expected, 2);
  }

  async verifyToolBesideQuestHero() {
    await expect
      .poll(() =>
        this.page.evaluate(() => {
          const api = window.__HEXOFLAT_TEST__!;
          const field = api.getQuestField();
          const hover = api.getToolHoverCoordinates();
          return (
            !!field &&
            !!hover &&
            api
              .getNeighbors(field.position)
              .some(
                (hex) => hex.columnIndex === hover.columnIndex && hex.rowIndex === hover.rowIndex,
              )
          );
        }),
      )
      .toBe(true);
    await expect(this.page.getByTestId('quest-tool-hex')).toBeVisible();
  }

  async readFieldSource(marker: TestHexCoordinates): Promise<ClonedFieldSource> {
    const source = await this.page.evaluate(() => {
      const api = window.__HEXOFLAT_TEST__!;
      return { hero: api.getHeroCoordinates(), terrain: api.getImpassableTerrain() };
    });
    if (!source.hero) throw new Error('The hero is not on the world map');
    expect(source.terrain.length).toBeGreaterThan(0);
    return { marker, hero: source.hero, terrain: source.terrain };
  }

  async verifyClonedField(source: ClonedFieldSource) {
    const field = await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getQuestField());
    if (!field) throw new Error('No quest run is open');
    expect(field.border).toEqual([{ hex: source.marker, objectKey: 'camping-entrance' }]);
    expect(field.exit).toEqual(source.marker);
    expect(field.position).toEqual(source.hero);
    expect(field.chest).toBeNull();
    expect(field.ground).toHaveLength(0);
    expect(sortTerrain(field.terrain)).toEqual(sortTerrain(source.terrain));
  }

  async freeNeighbour(): Promise<TestHexCoordinates> {
    const around = await this.page.evaluate(() => {
      const api = window.__HEXOFLAT_TEST__!;
      const field = api.getQuestField();
      if (!field) return null;
      const taken = [field.exit, ...field.terrain.map((cell) => cell.hex)];
      return { taken, neighbours: api.getNeighbors(field.position) };
    });
    const taken = new Set(around?.taken.flatMap((at) => (at ? [coordinateKey(at)] : [])));
    const hex = around?.neighbours.find((at) => !taken.has(coordinateKey(at)));
    if (!hex) throw new Error('No free hex beside the quest hero');
    return hex;
  }

  async verifyNoObjectTooltip() {
    await expect(this.page.getByTestId('hex-info-tooltip')).toHaveCount(0);
  }

  async verifyDoorTooltip() {
    await expect(this.page.getByTestId('hex-info-tooltip')).toHaveCount(1);
    await expect(this.page.getByTestId('hex-info-title')).toHaveText(/Camping|Табір/i);
  }

  async verifyNoActionOffered() {
    await expect(
      this.page.getByTestId('quest-tool-hex').getByTestId('tool-action-button'),
    ).toHaveCount(0);
    await expect(
      this.page.getByTestId('quest-tool-hex').getByTestId('tool-hide-button'),
    ).toBeVisible();
  }

  async approachRoute() {
    return this.page.evaluate(() => window.__HEXOFLAT_TEST__!.routeToTokenOnServer('treasure-map'));
  }

  async verifyQuestTabs() {
    for (const tab of ['hero', 'inventory', 'quest', 'events'])
      await expect(this.page.getByTestId(`hero-board-tab-${tab}`)).toBeVisible();
    await expect(this.page.getByTestId('hero-board-tab-path')).toBeHidden();
    await expect(this.page.getByTestId('hero-board-tab-quest')).toHaveClass(/is-active/);
  }

  async verifyFieldClosed() {
    await expect(this.page.getByTestId('quest-field')).toBeHidden();
  }

  async verifyQuestUrl() {
    await expect(this.page).toHaveURL(/\/world\/treasure-seeker-map$/);
  }

  async exitPoint() {
    const field = await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getQuestField());
    if (!field?.exit) throw new Error('No quest camping portal');
    return field.exit;
  }
}
