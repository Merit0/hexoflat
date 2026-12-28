import { showRefusal } from '@/services/world/refusal-messages';
import { useWorldMapStore } from '@/stores/world-map-store';
import type { ToolRing } from '@/tool-ring/tool-ring';

export function useTakeOutTool(ring: ToolRing | null) {
  const world = useWorldMapStore();

  return (id: string): void => {
    const use = world.snapshot?.toolUses?.find(({ toolId }) => toolId === id);
    if (!use) ring?.place(id);
    else if ('places' in use) ring?.place(id, use.places[0]);
    else showRefusal(use.refusal);
  };
}
