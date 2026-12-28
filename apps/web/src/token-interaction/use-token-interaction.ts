import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { useToolRing } from '@/tool-ring/tool-ring';
import { computed, watch, type Ref } from 'vue';
import { sendWorldCommand } from '@/services/inventory/inventory-sync';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { Interaction } from '@hexoflat/engine/token-interaction/interact';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { showStepRefusal } from '@/services/hero-movement/land-step';
import type { BoardSnapshot } from '@/services/world/board-snapshot';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';

interface TokenInteractionInput {
  tool: Readonly<Ref<{ toolId: string; cell: Readonly<IHexCoordinates> } | null>>;
  tokens: Readonly<Ref<BoardSnapshot['tokens']>>;
}

export function useTokenInteraction({ tool, tokens }: TokenInteractionInput) {
  const world = useWorldMapStore();
  const ring = useToolRing();
  const hero = useHeroStore();

  watch(
    () => world.snapshot?.portalExpiry?.originId,
    (originId, _, onCleanup) => {
      const expiry = world.snapshot?.portalExpiry;
      if (!originId || !expiry) return;
      async function expire() {
        const expectedMapId = world.snapshot?.boardId;
        if (!expectedMapId || world.snapshot?.portalExpiry?.originId !== originId) return;
        const result = await sendWorldCommand('WORLD_EXPIRE_PORTAL', {
          originId,
          expectedMapId,
        });
        if (result.ok) world.applyWorldResult(result);
        else if (world.currentMapId === expectedMapId) await world.refetchWorld();
      }
      const timer = setTimeout(() => {
        void expire();
      }, expiry.remainingMs);
      onCleanup(() => clearTimeout(timer));
    },
    { immediate: true },
  );

  const offered = computed<Interaction | null>(() => {
    const out = tool.value;
    if (!out) return null;
    const cell = coordinateKey(out.cell);
    const cellAction = world.snapshot?.cellOptions?.find(
      (option) => option.toolId === out.toolId && coordinateKey(option.cell) === cell,
    );
    if (cellAction) return cellAction;
    for (const { id: targetId, coordinates, options } of tokens.value) {
      if (coordinateKey(coordinates) !== cell) continue;
      const option = options.find(({ toolId }) => toolId === out.toolId);
      if (option) return { ...option, targetId };
    }
    return null;
  });

  async function interact(): Promise<void> {
    const interaction = offered.value;
    if (!interaction || hero.isHeroMoving) return;
    hero.isHeroMoving = true;
    try {
      const outcome = await world.interactOnServer(interaction);
      if (!outcome.ok) showStepRefusal(outcome.code);
      else if (interaction.action !== EHexActionType.ENTER) ring.putBack();
    } finally {
      hero.isHeroMoving = false;
    }
  }

  return { offered, interact };
}
