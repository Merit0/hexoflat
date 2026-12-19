import { MapRegistry } from '@hexoflat/engine/registry/world-map-registry';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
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
import { pathOf, type BoardSnapshot } from '@/services/world/board-snapshot';
import { HEX_WORLD_SIZE, type BoardCamera, type PaneSize } from '@/render/board-camera';
import { fogLookForBoardKind } from '@/render/fog-look';
import { createHexBoardApp } from '@/render/pixi-app';
import { createTilesLayer } from '@/render/layers/tiles-layer';
import { createHeroLayer } from '@/render/layers/hero-layer';
import { createMovePreviewLayer, type MovePreviewLayer } from '@/render/layers/move-preview-layer';
import { registerPortalFx } from '@/render/portal-fx';

interface UseHexBoardOptions {
  canvasRef: Ref<HTMLCanvasElement | null>;
  canvasSize: ComputedRef<PaneSize>;
  camera: ComputedRef<BoardCamera>;
  snapshot: ComputedRef<BoardSnapshot | null>;
  availableWill: ComputedRef<number | null>;
  costLabel(cost: number): string;
  onCellClick: (coordinates: IHexCoordinates) => void;
  onBoardReady?: () => void;
}

function showMovePreview(board: BoardSnapshot | null, at: IHexCoordinates, will: number | null) {
  if (!board?.heroCoordinates || board.engagement || will === null) return null;
  const key = coordinateKey(at);
  const cell = board.cells.find(({ coordinates }) => coordinateKey(coordinates) === key);
  if (cell?.kind !== 'revealed') return null;
  const entry = board.reach.find(({ at }) => coordinateKey(at) === key);
  if (!entry) return null;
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
        hover.value = cell && { at: cell.coordinates, boardId: displayedBoardId };
      },
    });
    const heroLayer = createHeroLayer({
      worldContainer: board.worldContainer,
      getTileSize: () => HEX_WORLD_SIZE,
    });
    const unregisterPortalFx = registerPortalFx({
      enter: (portal) => heroLayer.playPortalEnter(portal),
      exit: (portal) => heroLayer.playPortalExit(portal),
      release: () => heroLayer.releasePortal(),
    });

    let previewLayer: MovePreviewLayer | undefined;
    const stopPreview = watchEffect(() => {
      const { value: snapshot } = opts.snapshot;
      const hovered = hover.value;
      const preview =
        hovered && hovered.boardId === snapshot?.boardId && !playing.value
          ? showMovePreview(snapshot, hovered.at, opts.availableWill.value)
          : null;
      if (preview) {
        previewLayer ??= createMovePreviewLayer({
          worldContainer: board.worldContainer,
          getTileSize: () => HEX_WORLD_SIZE,
        });
      }
      previewLayer?.sync({
        segments: preview?.segments ?? [],
        reachable: preview?.reachable ?? false,
        effort: false,
        markerCoord: preview && hovered ? hovered.at : null,
        markerKind: 'move',
        costLabel: preview ? opts.costLabel(preview.cost) : undefined,
      });
    });

    function syncCells(snapshot: BoardSnapshot | null) {
      displayedBoardId = snapshot?.boardId;
      const location = snapshot?.locationKey;
      tilesLayer.syncCells(
        snapshot?.cells ?? [],
        fogLookForBoardKind(location && MapRegistry.get(location)?.boardKind),
      );
    }

    const stopCells = watch(
      [() => opts.snapshot.value?.cells, () => opts.snapshot.value?.locationKey],
      () => {
        if (!playing.value) syncCells(opts.snapshot.value);
      },
      { immediate: true },
    );
    const stopHero = watch(
      [
        () => opts.snapshot.value?.heroCoordinates?.columnIndex,
        () => opts.snapshot.value?.heroCoordinates?.rowIndex,
      ],
      () => {
        if (!playing.value) heroLayer.syncHero(opts.snapshot.value?.heroCoordinates ?? null);
      },
      { immediate: true },
    );
    const unregisterWalk = registerWalkPlayback(async (source, steps, apply) => {
      if (source.boardId !== displayedBoardId) return apply();
      const cells = new Map(source.cells.map((cell) => [coordinateKey(cell.coordinates), cell]));
      playing.value = true;
      try {
        const destination = apply();
        await nextTick();
        if (cancelled) return destination;
        await heroLayer.playWalk(steps, ({ revealed }) => {
          for (const cell of revealed) cells.set(coordinateKey(cell.coordinates), cell);
          if (revealed.length) syncCells({ ...source, cells: [...cells.values()] });
        });
        return destination;
      } finally {
        if (!cancelled) {
          syncCells(opts.snapshot.value);
          heroLayer.placeHero(opts.snapshot.value?.heroCoordinates ?? null);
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
      previewLayer?.destroy();
      stopCells();
      stopHero();
      stopCamera();
      unregisterWalk();
      unregisterPortalFx();
      tilesLayer.destroy();
      heroLayer.destroy();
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
