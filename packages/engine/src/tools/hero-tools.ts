export const HAND_SLOTS = ['weapon', 'shield'] as const;

type HandSlot = (typeof HAND_SLOTS)[number];

export interface ActorTool {
  readonly id: string;
  readonly kind: 'hand';
  readonly slot: HandSlot;
}

export function toolsOf(actorTokenId: string): readonly ActorTool[] {
  return HAND_SLOTS.map((slot) => ({ id: `${actorTokenId}:hand:${slot}`, kind: 'hand', slot }));
}
