import type { EDimension } from '../dimensions/dimensions';

export interface HeroProfile {
  id: string;
  name: string;
  readonly origin: EDimension;
  createdAt: string;
}
