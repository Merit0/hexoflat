import { keepsFogFromPlayer, type BoardDescriptor } from '../boards/board-descriptors';
import { isDelveLocation } from '../registry/location-key';

export interface FogBoard {
  descriptor: unknown;
  locationKey: string;
}

export function boardKeepsFog({ descriptor, locationKey }: FogBoard): boolean {
  if (descriptor) return keepsFogFromPlayer(descriptor as BoardDescriptor);
  return isDelveLocation(locationKey);
}
