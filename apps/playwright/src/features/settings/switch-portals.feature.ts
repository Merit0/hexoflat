import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';

export class SwitchPortalsFeature extends BaseFeature {
  private readonly campingMap = new CampingMapPage();

  async switchTo(portals: 'ON' | 'OFF'): Promise<void> {
    await this.step(`Switch the portals ${portals} in Settings`, async () => {
      await this.campingMap.mapSessionControls.clickSettings();
      await this.campingMap.settingsOverlay.clickPortals();
      await this.campingMap.settingsOverlay.verifyPortals(portals);
      await this.campingMap.settingsOverlay.close();
    });
  }

  async verifyToolOffersAction(): Promise<void> {
    await this.step('Verify the tool on the portal offers its action', () =>
      this.campingMap.toolActionOverlay.verifyActionIsOffered(),
    );
  }

  async verifyPortals(portals: 'ON' | 'OFF'): Promise<void> {
    await this.step(`Verify Settings shows the portals ${portals}`, async () => {
      await this.campingMap.mapSessionControls.clickSettings();
      await this.campingMap.settingsOverlay.verifyPortals(portals);
      await this.campingMap.settingsOverlay.close();
    });
  }
}
