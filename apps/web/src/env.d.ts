/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  /**
   * Set to 'true' only by the e2e build (see apps/playwright/playwright.config.ts's
   * webServer command) to expose `window.__HEXOFLAT_TEST__`. Undefined in every
   * normal build, which makes the hook code dead and tree-shakes it away.
   */
  readonly VITE_E2E_HOOKS?: string;
  readonly VITE_AUTH_HERO_CODE?: string;
  readonly VITE_AUTH_PASSKEY?: string;
  readonly VITE_SHOP_TRADE_TAB?: string;
  readonly VITE_DEV_BOARD_PANEL?: string;
  readonly VITE_E2E_BOARD_DIAGNOSTICS?: string;
  readonly VITE_AUTH_GUARDIAN_SIGNUP?: string;
  readonly VITE_AUTH_PLACEHOLDER_LINKS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<Record<string, never>, Record<string, never>, unknown>;
  export default component;
}
