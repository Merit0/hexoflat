import { ETokenType } from '../abstraction/hexobject-abstraction';
import { z } from 'zod';
import {
  baseTokenTypeSchema,
  mapTierSchema,
  type TBaseTokenType,
  type TMapTier,
} from './token-keys';

export interface DropContext {
  tokenType: TBaseTokenType;
  mapTier: TMapTier;
}

export const dropContextSchema = z.strictObject({
  tokenType: baseTokenTypeSchema,
  mapTier: mapTierSchema,
});

export const DEFAULT_MAP_TIER: TMapTier = 1;

export const DEFAULT_DROP_CONTEXT: DropContext = {
  tokenType: ETokenType.IDOL,
  mapTier: DEFAULT_MAP_TIER,
};
