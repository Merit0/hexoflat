import { attachVortex, type PortalVortex } from './portal-vortex';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { Container } from 'pixi.js';
import { getPrototype } from '@hexoflat/engine';
import { contentKey } from '@hexoflat/engine/content/content-keys';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { calcHexPixelPosition } from '@hexoflat/engine/utils/hex-utils';
import { shownKindOf, type WorldWalk } from '@hexoflat/engine/world/server-world';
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
  portal?: PortalVortex;
}

export interface TokenLayer {
  enterPortal(heroId: string, portalId: string): Promise<void>;
  exitPortal(heroId: string, cell: IHexCoordinates): Promise<void>;
  syncTokens(tokens: BoardSnapshot['tokens'], boardId?: string): void;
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
  return {
    kind,
    token,
    portal: attachVortex(kind, token),
  };
}

export function createTokenLayer(worldContainer: Container): TokenLayer {
  const container = new Container();
  worldContainer.addChild(container);
  const nodes = new Map<string, TokenNode>();
  const fading = new Set<TokenNode>();
  let moving: Tween | null = null;
  let travellingHero: HexToken | undefined;
  const unregister = registerTokenLayer(() => !moving);

  function stopWalk(): void {
    const running = moving;
    moving = null;
    running?.cancel();
    if (!travellingHero) return;
    travellingHero.body.rotation = 0;
    travellingHero.body.scale.set(1);
    travellingHero.root.alpha = 1;
    travellingHero = undefined;
  }

  function destroyNode(node: TokenNode) {
    node.portal?.destroy();
    node.token.destroy();
  }

  function dropNode(id: string, node: TokenNode): void {
    nodes.delete(id);
    fade(node);
  }

  function fade(node: TokenNode) {
    if (!node.portal) return destroyNode(node);
    fading.add(node);
    node.portal.fadeOut(() => {
      if (fading.delete(node)) destroyNode(node);
    });
  }

  function nodeOf(view: BoardSnapshot['tokens'][number]): TokenNode {
    const { id } = view;
    const kind = shownKindOf(view);
    const held = nodes.get(id);
    if (held?.kind === kind) return held;
    if (held) dropNode(id, held);
    const node = createNode(kind);
    nodes.set(id, node);
    return node;
  }

  let displayedBoard: string | undefined;

  function clearNodes() {
    for (const node of nodes.values()) destroyNode(node);
    for (const node of fading) destroyNode(node);
    nodes.clear();
    fading.clear();
  }

  function syncTokens(tokens: BoardSnapshot['tokens'], boardId?: string): void {
    stopWalk();
    if (boardId !== displayedBoard) {
      clearNodes();
      displayedBoard = boardId;
    }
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

  async function animateHero(
    hero: HexToken,
    portal: { x: number; y: number },
    phase: 'enter' | 'exit',
  ) {
    stopWalk();
    const { x, y } = hero.root;
    container.addChild(hero.root);
    const entering = phase === 'enter';
    const frame = (progress: number) => {
      const eased = easeOutCubic(progress);
      const depth = entering ? eased : 1 - eased;
      hero.root.position.set(x + (portal.x - x) * depth, y + (portal.y - y) * depth);
      hero.body.rotation = (entering ? 1 : -1) * depth * Math.PI * 2;
      hero.body.scale.set(1 - 0.85 * depth);
      hero.root.alpha = 1 - depth;
    };
    travellingHero = hero;
    frame(0);
    const tween = runTween(entering ? 650 : 500, frame);
    moving = tween;
    await tween.done;
    if (moving !== tween) return;
    moving = null;
    if (!entering) hero.body.rotation = 0;
  }

  return {
    async enterPortal(heroId, portalId) {
      const hero = nodes.get(heroId)?.token;
      const portal = nodes.get(portalId)?.token;
      if (hero && portal) await animateHero(hero, portal.root.position, 'enter');
    },
    async exitPortal(heroId, cell) {
      const hero = nodes.get(heroId)?.token;
      if (!hero) return;
      const position = calcHexPixelPosition({ coordinates: cell }, w, h);
      const visible = [...nodes.values()].some(
        (node) =>
          node.portal && node.token.root.x === position.x && node.token.root.y === position.y,
      );
      if (!visible) {
        const fadingPortal = createNode(HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT);
        fadingPortal.token.root.position.set(position.x, position.y);
        container.addChild(fadingPortal.token.root);
        fade(fadingPortal);
      }
      await animateHero(hero, position, 'exit');
    },
    syncTokens,
    playWalk,
    destroy() {
      stopWalk();
      unregister();
      clearNodes();
      container.destroy();
    },
  };
}
