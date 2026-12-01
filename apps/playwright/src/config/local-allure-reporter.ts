import { rmSync } from 'node:fs';
import { join } from 'node:path';
import type { FullConfig } from '@playwright/test';
import type { TestCase } from '@playwright/test/reporter';
import { AllureReporter } from 'allure-playwright';

export default class LocalAllureReporter extends AllureReporter {
  private started = false;

  override onConfigure(config: FullConfig): void {
    super.onConfigure(config);
    this.options = {
      ...this.options,
      resultsDir: join(config.projects[0].outputDir, 'allure-results'),
    };
  }

  override onTestBegin(test: TestCase): void {
    if (!this.started && this.options.resultsDir) {
      rmSync(this.options.resultsDir, { recursive: true, force: true });
      this.started = true;
    }

    super.onTestBegin(test);
  }
}
