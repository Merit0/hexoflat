import type { DelveAccess } from '@hexoflat/engine/delves/delve-access';
import { DELVE_ACCESS_ENDPOINT } from './delve-access-endpoint';

export async function requestDelveAccess(
  locationKey: string,
  change?: { entranceId?: string; blocked: boolean },
): Promise<DelveAccess | null> {
  try {
    const response = await fetch(DELVE_ACCESS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locationKey, change }),
    });
    if (!response.ok) return null;
    return (await response.json()) as DelveAccess;
  } catch {
    return null;
  }
}
