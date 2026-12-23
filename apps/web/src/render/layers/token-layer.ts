import { Container } from 'pixi.js';
import { getPrototype } from '@hexoflat/engine';
import { contentKey } from '@hexoflat/engine/content/content-keys';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { calcHexPixelPosition } from '@hexoflat/engine/utils/hex-utils';
import type { WorldWalk } from '@hexoflat/engine/world/server-world';
import { HEX_WORLD_SIZE } from '@/render/board-camera';
import { createHexToken, type HexToken } from '@/render/hex-token';
import { registerTokenLayer } from '@/render/render-stats';
import { easeOutCubic, runTween, type Tween } from '@/render/tween';
import type { BoardSnapshot } from '@/services/world/board-snapshot';

const MOVE_DURATION_MS = 180;

type WalkStep = WorldWalk['steps'][number];

interface TokenNode {
  kind: string;
  token: HexToken;
}

export interface TokenLayer {
  syncTokens(tokens: BoardSnapshot['tokens']): void;
  playWalk(
    tokenId: string,
    steps: readonly WalkStep[],
    arrive: (step: WalkStep) => void,
  ): Promise<void>;
  destroy(): void;
}

const { w, h } = HEX_WORLD_SIZE;

function createNode(kind: string): TokenNode {
  const { spritePath, groupType } = getPrototype(contentKey(kind));
  const token = createHexToken(spritePath, groupType);
  token.layout(w, h);
  token.body.position.set(w / 2, h / 2);
  return { kind, token };
}

export function createTokenLayer(worldContainer: Container): TokenLayer {
  const container = new Container();
  worldContainer.addChild(container);
  const nodes = new Map<string, TokenNode>();
  let moving: Tween | null = null;
  const unregister = registerTokenLayer(() => !moving);

  function stopWalk(): void {
    const running = moving;
    moving = null;
    running?.cancel();
  }

  function dropNode(id: string, { token }: TokenNode): void {
    token.destroy();
    nodes.delete(id);
  }

  function nodeOf({ id, kind }: BoardSnapshot['tokens'][number]): TokenNode {
    const held = nodes.get(id);
    if (held?.kind === kind) return held;
    if (held) dropNode(id, held);
    const node = createNode(kind);
    nodes.set(id, node);
    return node;
  }

  function syncTokens(tokens: BoardSnapshot['tokens']): void {
    stopWalk();
    const present = new Set(tokens.map(({ id }) => id));
    for (const [id, node] of nodes) if (!present.has(id)) dropNode(id, node);
    for (const view of tokens) {
      const { root } = nodeOf(view).token;
      const { x, y } = calcHexPixelPosition(view, w, h);
      root.position.set(x, y);
      container.addChild(root);
    }
  }

  async function moveTo({ root }: HexToken, coordinates: IHexCoordinates): Promise<boolean> {
    const from = { x: root.x, y: root.y };
    const to = calcHexPixelPosition({ coordinates }, w, h);
    const running = runTween(MOVE_DURATION_MS, (progress) => {
      const eased = easeOutCubic(progress);
      root.position.set(from.x + (to.x - from.x) * eased, from.y + (to.y - from.y) * eased);
    });
    moving = running;
    await running.done;
    if (moving !== running) return false;
    moving = null;
    root.position.set(to.x, to.y);
    return true;
  }

  async function playWalk(
    tokenId: string,
    steps: readonly WalkStep[],
    arrive: (step: WalkStep) => void,
  ): Promise<void> {
    stopWalk();
    const node = nodes.get(tokenId);
    if (!node) return;
    for (const step of steps) {
      if (!(await moveTo(node.token, step.coordinates))) return;
      arrive(step);
    }
  }

  return {
    syncTokens,
    playWalk,
    destroy() {
      stopWalk();
      unregister();
      for (const [id, node] of nodes) dropNode(id, node);
      container.destroy();
    },
  };
}
