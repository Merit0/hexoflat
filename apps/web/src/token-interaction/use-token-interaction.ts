import { computed, type Ref } from 'vue';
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
  const hero = useHeroStore();

  const offered = computed<Interaction | null>(() => {
    const out = tool.value;
    if (!out) return null;
    const cell = coordinateKey(out.cell);
    const interactions = tokens.value
      .filter(({ coordinates }) => coordinateKey(coordinates) === cell)
      .flatMap(({ id: targetId, options }) =>
        options
          .filter(({ toolId }) => toolId === out.toolId)
          .map(({ toolId, action }) => ({ toolId, targetId, action })),
      );
    return interactions.at(0) ?? null;
  });

  async function interact(): Promise<void> {
    const interaction = offered.value;
    if (!interaction || hero.isHeroMoving) return;
    hero.isHeroMoving = true;
    try {
      const outcome = await world.interactOnServer(interaction);
      if (!outcome.ok) showStepRefusal(outcome.code);
    } finally {
      hero.isHeroMoving = false;
    }
  }

  return { offered, interact };
}
