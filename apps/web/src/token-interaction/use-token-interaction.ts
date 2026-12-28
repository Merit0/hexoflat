import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { useToolRing } from '@/tool-ring/tool-ring';
import { computed, type Ref } from 'vue';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { Interaction } from '@hexoflat/engine/token-interaction/interaction-options';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { showRefusal } from '@/services/world/refusal-messages';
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

  const offered = computed<Interaction | null>(() => {
    const out = tool.value;
    if (!out) return null;
    const cell = coordinateKey(out.cell);
    const use = world.snapshot?.toolUses?.find(({ toolId }) => toolId === out.toolId);
    if (use && 'places' in use && use.places.some((place) => coordinateKey(place) === cell))
      return { action: EHexActionType.USE, toolId: out.toolId, at: out.cell };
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
      if (!outcome.ok) showRefusal(outcome.code);
      else if (interaction.action !== EHexActionType.ENTER) ring.putBack();
    } finally {
      hero.isHeroMoving = false;
    }
  }

  return { offered, interact };
}
