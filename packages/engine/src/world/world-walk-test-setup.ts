import type { WalkContext } from './world-walk';

export const PLAIN_WALK: WalkContext = { view: 'PLAYER', completeStep: (_before, step) => step };
