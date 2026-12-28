import type { StaticBoardDrawing } from '../content/boards/schemas';
import type * as LocationKeys from '../registry/location-key';

export const redrawn: { drawing: StaticBoardDrawing | null } = { drawing: null };

export async function withRedrawnSilesia(
  importOriginal: <T>() => Promise<T>,
): Promise<typeof LocationKeys> {
  const real = await importOriginal<typeof LocationKeys>();
  const locationRow = (key: LocationKeys.LocationKey) =>
    key === 'silesia' && redrawn.drawing
      ? { ...real.locationRow(key), drawing: redrawn.drawing }
      : real.locationRow(key);
  return { ...real, locationRow } as typeof LocationKeys;
}
