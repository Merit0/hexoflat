import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { StandingActor } from './actor-stand';

export type StandOverride = (token: THexobject, actor: StandingActor) => boolean | null;

export const standOverride: StandOverride = () => null;
