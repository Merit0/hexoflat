import type { RandomNumberGenerator } from '../../../utils/random';
import type { CountRequest, ICountRoller, IWeightedPicker } from './generator-contracts';

export class WeightedCountRoller implements ICountRoller {
  constructor(private readonly picker: IWeightedPicker) {}

  roll(request: CountRequest, rng: RandomNumberGenerator): number {
    const rolled = this.picker.pick(request.countWeights, rng) ?? 0;
    const wanted = Math.min(rolled, request.maxCount);
    if (request.isExact && wanted > request.poolSize)
      throw new Error(
        `ATTRIBUTE_COUNT_UNSATISFIABLE: ${wanted} attributes of a pool of ${request.poolSize}`,
      );
    return Math.max(0, Math.min(wanted, request.poolSize));
  }
}
