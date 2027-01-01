import { EHexActionType, TOOL_ACTIONS } from '@hexoflat/engine/enums/hex-action-type';
import { openStashBoard } from '@/composables/use-stash-board';
import { useToolRing } from '@/tool-ring/tool-ring';
import { computed, ref, type Ref } from 'vue';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { Interaction } from '@hexoflat/engine/token-interaction/interaction-options';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { showRefusal } from '@/services/world/refusal-messages';
import type { BoardSnapshot } from '@/services/world/board-snapshot';
import { isTokenFlipping, tokenFlipEnd } from '@/services/world/token-flips';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';

interface TokenInteractionInput {
  tool: Readonly<Ref<{ toolId: string; cell: Readonly<IHexCoordinates> } | null>>;
  tokens: Readonly<Ref<BoardSnapshot['tokens']>>;
}

const harvestedIdOf = (interaction: Interaction): string | null =>
  'targetId' in interaction && TOOL_ACTIONS.some((action) => action === interaction.action)
    ? interaction.targetId
    : null;

export function useTokenInteraction({ tool, tokens }: TokenInteractionInput) {
  const world = useWorldMapStore();
  const ring = useToolRing();
  const hero = useHeroStore();
  const isToolHidden = ref(false);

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
      if (option) return isTokenFlipping(targetId) ? null : { ...option, targetId };
    }
    return null;
  });

  async function interact(): Promise<void> {
    const interaction = offered.value;
    if (!interaction || hero.isHeroMoving) return;
    hero.isHeroMoving = true;
    const harvestedId = harvestedIdOf(interaction);
    isToolHidden.value = harvestedId !== null;
    try {
      const outcome = await world.interactOnServer(interaction);
      if (!outcome.ok) showRefusal(outcome.code);
      else if (interaction.action !== EHexActionType.ENTER) ring.putBack();
      if (outcome.ok && harvestedId) await tokenFlipEnd(harvestedId);
      if (outcome.ok && interaction.action === EHexActionType.OPEN) await openStashBoard();
    } finally {
      isToolHidden.value = false;
      hero.isHeroMoving = false;
    }
  }

  return { offered, interact, isToolHidden };
}
