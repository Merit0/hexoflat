import { deepFreeze } from '../utils/freeze/deep-freeze';
import type { TBackPool } from './content-schema';

export type TBackPools = Readonly<Record<string, TBackPool>>;

export const BACK_POOLS: TBackPools = deepFreeze({});
