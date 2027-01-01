import { nextTick, shallowReactive } from 'vue';

const running = shallowReactive(new Map<string, Promise<void>>());

export function trackTokenFlip(tokenId: string, done: Promise<void>): void {
  running.set(tokenId, done);
  void done.finally(() => {
    if (running.get(tokenId) === done) running.delete(tokenId);
  });
}

export function isTokenFlipping(tokenId: string): boolean {
  return running.has(tokenId);
}

export async function tokenFlipEnd(tokenId: string): Promise<void> {
  await nextTick();
  await running.get(tokenId);
}
