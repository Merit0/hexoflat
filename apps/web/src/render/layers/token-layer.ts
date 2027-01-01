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
import { textureSettled } from '@/render/texture-cache';
import { createTokenFlip, prefersReducedMotion, type TokenFlip } from '@/render/token-flip';
import type { BoardSnapshot } from '@/services/world/board-snapshot';
import { coveredTokenIds } from '@/services/world/token-stack';
import { trackTokenFlip } from '@/services/world/token-flips';

const MOVE_DURATION_MS = 180;

type WalkStep = WorldWalk['steps'][number];

type TokenView = BoardSnapshot['tokens'][number];

interface TokenNode {
  kind: string;
  face: TokenView['face'];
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

function createNode(kind: string, face?: TokenView['face']): TokenNode {
  const { spritePath, groupType } = getPrototype(contentKey(kind));
  const token = createHexToken(spritePath, groupType);
  token.layout(w, h);
  token.body.position.set(w / 2, h / 2);
  return {
    kind,
    face,
    token,
    portal: attachVortex(kind, token),
  };
}

export function createTokenLayer(worldContainer: Container): TokenLayer {
  const container = new Container();
  worldContainer.addChild(container);
  const nodes = new Map<string, TokenNode>();
  const fading = new Set<TokenNode>();
  const flips = new Map<string, { flip: TokenFlip; front: TokenNode }>();
  let order: readonly string[] = [];
  let moving: Tween | null = null;
  let travellingHero: HexToken | undefined;
  const unregister = registerTokenLayer(() => !moving && !flips.size);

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

  function endFlip(id: string): void {
    const running = flips.get(id);
    const back = nodes.get(id)?.token.root;
    if (!running || !back) return;
    const { flip, front } = running;
    flips.delete(id);
    flip.cancel();
    back.position.set(flip.root.x - w / 2, flip.root.y - h / 2);
    const above = order
      .slice(order.indexOf(id) + 1)
      .map((other) => nodes.get(other)?.token.root)
      .find((root) => root?.parent === container);
    if (above) container.addChildAt(back, container.getChildIndex(above));
    else container.addChild(back);
    destroyNode(front);
    flip.root.destroy({ children: true });
  }

  function startFlip(id: string, front: TokenNode, back: TokenNode): void {
    const ready = textureSettled(getPrototype(contentKey(back.kind)).spritePath);
    const flip = createTokenFlip(front.token, back.token, ready);
    flips.set(id, { flip, front });
    const landed = flip.done.then(() => {
      if (flips.get(id)?.flip === flip) endFlip(id);
    });
    trackTokenFlip(id, landed);
  }

  function dropNode(id: string, node: TokenNode): void {
    endFlip(id);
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

  function nodeOf(view: TokenView): TokenNode {
    const { id, face } = view;
    const kind = shownKindOf(view);
    const held = nodes.get(id);
    const isTurned = held?.face === 'FRONT' && face === 'BACK' && !prefersReducedMotion();
    if (held?.kind === kind && !isTurned) {
      held.face = face;
      return held;
    }
    if (held && !isTurned) dropNode(id, held);
    const node = createNode(kind, face);
    nodes.set(id, node);
    if (held && isTurned) startFlip(id, held, node);
    return node;
  }

  let displayedBoard: string | undefined;

  function clearNodes() {
    for (const id of [...flips.keys()]) endFlip(id);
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
    order = tokens.map(({ id }) => id);
    const covered = coveredTokenIds(tokens);
    for (const view of tokens) {
      const { root } = nodeOf(view).token;
      root.visible = !covered.has(view.id);
      const { x, y } = calcHexPixelPosition(view, w, h);
      const flip = flips.get(view.id)?.flip;
      if (flip) {
        flip.root.position.set(x + w / 2, y + h / 2);
        continue;
      }
      root.position.set(x, y);
      container.addChild(root);
    }
    for (const { flip } of flips.values()) container.addChild(flip.root);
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
