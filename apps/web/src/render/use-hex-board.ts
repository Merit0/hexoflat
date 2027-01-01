import { MapRegistry } from '@hexoflat/engine/registry/world-map-registry';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { registerPortalAnimation } from '@/services/world/portal-animation';
import { registerWalkPlayback } from '@/services/world/served-world';
import {
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  watchEffect,
  type ComputedRef,
  type Ref,
} from 'vue';
import { heroTokenOn, pathOf, type BoardSnapshot } from '@/services/world/board-snapshot';
import { depletedResourcesOf } from '@/services/world/depleted-resources';
import { HEX_WORLD_SIZE, type BoardCamera, type PaneSize } from '@/render/board-camera';
import { fogLookForBoardKind } from '@/render/fog-look';
import { createHexBoardApp } from '@/render/pixi-app';
import { createTilesLayer } from '@/render/layers/tiles-layer';
import { createTokenLayer } from '@/render/layers/token-layer';
import { createMovePreviewLayer } from '@/render/layers/move-preview-layer';

interface UseHexBoardOptions {
  canvasRef: Ref<HTMLCanvasElement | null>;
  canvasSize: ComputedRef<PaneSize>;
  camera: ComputedRef<BoardCamera>;
  snapshot: ComputedRef<BoardSnapshot | null>;
  availableWill: ComputedRef<number>;
  costLabel(cost: number): string;
  onCellClick: (coordinates: IHexCoordinates) => void;
  onCellHover?: (coordinates: IHexCoordinates) => void;
  onCellLeave: () => void;
  onBoardReady?: () => void;
}

function movePreviewAt(board: BoardSnapshot | null, at: IHexCoordinates, will: number) {
  const entry = board?.reach.get(coordinateKey(at));
  if (!board || !entry) return null;
  return {
    segments: pathOf(board.reach, at).slice(0, -1),
    reachable: entry.cost <= will,
    cost: entry.cost,
  };
}

function waitForValidSize(size: ComputedRef<PaneSize>): Promise<PaneSize> {
  return new Promise((resolve) => {
    if (size.value.width > 0 && size.value.height > 0) {
      resolve(size.value);
      return;
    }

    const stop = watch(size, (next) => {
      if (next.width <= 0 || next.height <= 0) return;
      stop();
      resolve(next);
    });
  });
}

export function useHexBoard(opts: UseHexBoardOptions) {
  let cancelled = false;
  let dispose: (() => void) | undefined;

  onMounted(async () => {
    const canvas = opts.canvasRef.value;
    if (!canvas) return;

    const initialSize = await waitForValidSize(opts.canvasSize);
    if (cancelled) return;

    const board = await createHexBoardApp(canvas, initialSize.width, initialSize.height);
    if (cancelled) {
      board.destroy();
      return;
    }

    const playing = ref(false);
    const hover = ref<{ at: IHexCoordinates; boardId: string | undefined } | null>(null);
    let displayedBoardId: string | undefined;
    const tilesLayer = createTilesLayer({
      worldContainer: board.worldContainer,
      onCellClick: (cell) => opts.onCellClick(cell.coordinates),
      onCellHover: (cell) => {
        hover.value =
          cell?.kind === 'revealed' ? { at: cell.coordinates, boardId: displayedBoardId } : null;
        if (cell?.kind === 'revealed') opts.onCellHover?.(cell.coordinates);
        else opts.onCellLeave();
      },
    });
    const tokenLayer = createTokenLayer(board.worldContainer);

    const previewLayer = createMovePreviewLayer({
      worldContainer: board.worldContainer,
      getTileSize: () => HEX_WORLD_SIZE,
    });
    const stopPreview = watchEffect(() => {
      const { value: snapshot } = opts.snapshot;
      const hovered = hover.value;
      const preview =
        hovered && hovered.boardId === snapshot?.boardId && !playing.value
          ? movePreviewAt(snapshot, hovered.at, opts.availableWill.value)
          : null;
      previewLayer.sync({
        segments: preview?.segments ?? [],
        reachable: preview?.reachable ?? false,
        effort: false,
        marker:
          preview && hovered && preview.cost > 0
            ? { kind: 'cost', at: hovered.at, label: opts.costLabel(preview.cost) }
            : null,
      });
    });

    function syncCells(
      snapshot: BoardSnapshot | null,
      depleted = snapshot ? depletedResourcesOf(snapshot) : undefined,
    ) {
      displayedBoardId = snapshot?.boardId;
      const location = snapshot?.locationKey;
      tilesLayer.syncCells(
        snapshot?.cells ?? [],
        fogLookForBoardKind(location && MapRegistry.get(location)?.boardKind),
        depleted,
      );
    }

    const stopCells = watch(
      [
        () => opts.snapshot.value?.cells,
        () => opts.snapshot.value?.tokens,
        () => opts.snapshot.value?.locationKey,
      ],
      () => {
        if (!playing.value) syncCells(opts.snapshot.value);
      },
      { immediate: true },
    );
    const stopTokens = watch(
      () => opts.snapshot.value?.tokens,
      (tokens) => {
        if (!playing.value) tokenLayer.syncTokens(tokens ?? [], opts.snapshot.value?.boardId);
      },
      { immediate: true },
    );
    const unregisterPortal = registerPortalAnimation(async (source, target) => {
      await nextTick();
      const hero = heroTokenOn(source);
      if (!hero || cancelled || source.boardId !== displayedBoardId) return;
      if (typeof target === 'string') await tokenLayer.enterPortal(hero.id, target);
      else await tokenLayer.exitPortal(hero.id, target);
    });
    const unregisterWalk = registerWalkPlayback(async (source, steps, apply) => {
      const walker = heroTokenOn(source);
      if (!walker || source.boardId !== displayedBoardId) return apply();
      const depleted = depletedResourcesOf(source);
      const cells = new Map(source.cells.map((cell) => [coordinateKey(cell.coordinates), cell]));
      playing.value = true;
      try {
        const destination = apply();
        await nextTick();
        if (cancelled) return destination;
        await tokenLayer.playWalk(walker.id, steps, ({ revealed }) => {
          for (const cell of revealed) cells.set(coordinateKey(cell.coordinates), cell);
          if (revealed.length) syncCells({ ...source, cells: [...cells.values()] }, depleted);
        });
        return destination;
      } finally {
        if (!cancelled) {
          syncCells(opts.snapshot.value);
          tokenLayer.syncTokens(opts.snapshot.value?.tokens ?? [], opts.snapshot.value?.boardId);
        }
        playing.value = false;
      }
    });
    const stopCamera = watch(
      [opts.canvasSize, opts.camera],
      ([size, camera]) => {
        board.resize(size.width, size.height);
        board.setCamera(camera);
        board.renderNow();
      },
      { immediate: true },
    );

    dispose = () => {
      stopPreview();
      previewLayer.destroy();
      stopCells();
      stopTokens();
      stopCamera();
      unregisterWalk();
      unregisterPortal();
      tilesLayer.destroy();
      tokenLayer.destroy();
      board.destroy();
    };
    board.onFirstFramePresented(() => {
      if (!cancelled) opts.onBoardReady?.();
    });
  });

  onBeforeUnmount(() => {
    cancelled = true;
    dispose?.();
  });
}
