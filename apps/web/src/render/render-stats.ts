import { Ticker } from 'pixi.js';

export interface RenderStats {
  liveApps: number;
  sharedTickerListeners: number;
  tokensSettled: boolean | null;
}

let liveApps = 0;
let tokenLayer: (() => boolean) | null = null;

export function trackBoardApp(): () => void {
  liveApps += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    liveApps -= 1;
  };
}

export function registerTokenLayer(settled: () => boolean): () => void {
  tokenLayer = settled;
  return () => {
    if (tokenLayer === settled) tokenLayer = null;
  };
}

export function renderStats(): RenderStats {
  return {
    liveApps,
    sharedTickerListeners: Ticker.shared.count,
    tokensSettled: tokenLayer ? tokenLayer() : null,
  };
}
