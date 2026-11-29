import { expect } from '@playwright/test';
import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import { OpenCampingMapFeature } from './open-camping-map.feature';
import '@framework/test-api';

type BoardTraceView = { mapId: string; hash: string };

export class BoardDiagnosticsFeature extends BaseFeature {
  private readonly map = new CampingMapPage();

  async openGeneratedBoard(): Promise<void> {
    await this.step('Open a server-generated delve board', async () => {
      await new OpenCampingMapFeature().open();
      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.prepareKnowledgeWorld(50, 'cave'));
      await this.map.verifyUrlMatches(/\/world\/cave$/);
      await this.map.activeBoard.waitForReady();
    });
  }

  async readServerTrace(): Promise<BoardTraceView> {
    return this.step('Display the hash returned by the API for the held board', async () => {
      const mapId = await this.heldMapId();
      const endpoint = `/player/dev/board-diagnostics/${mapId}`;
      const [response] = await Promise.all([
        this.page.waitForResponse((reply) => new URL(reply.url()).pathname === endpoint),
        this.map.devBoard.openDiagnostics(),
      ]);
      expect(response.ok()).toBe(true);
      const result = (await response.json()) as {
        status: string;
        mapId: string;
        generation: { hash: string };
      };
      expect(result).toMatchObject({ status: 'AVAILABLE', mapId });
      const { hash } = result.generation;
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
      await this.map.devBoard.verifyTrace(mapId, hash);
      return { mapId, hash };
    });
  }

  async trySyntheticPreview(): Promise<void> {
    await this.step(
      'Inspect and regenerate the synthetic preview without moving the hero',
      async () => {
        const mapId = await this.heldMapId();
        const coordinates = await this.map.hexBoard.requireHeroCoordinates();
        await this.map.devBoard.inspectAndRegeneratePreview();
        expect(await this.heldMapId()).toBe(mapId);
        await this.map.hexBoard.verifyHeroSettledAt(coordinates);
      },
    );
  }

  async reloadBoard(): Promise<void> {
    await this.step('Reload the held server board', async () => {
      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
      await this.map.reload();
      await this.map.verifyUrlMatches(/\/world\/cave$/);
      await this.map.activeBoard.waitForReady();
    });
  }

  private async heldMapId(): Promise<string> {
    const mapId = await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getHeldMapId());
    if (!mapId) throw new Error('Expected an active server board');
    return mapId;
  }
}
