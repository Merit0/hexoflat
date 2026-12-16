import type { THexobject } from '../abstraction/hexobject-abstraction';

interface ServedTile {
  hexobject?: THexobject | null;
  hiddenObject?: THexobject | null;
}

export function servedTop(tile: object | undefined): THexobject | null {
  return (tile as ServedTile | undefined)?.hexobject ?? null;
}

export function servedHidden(tile: object | undefined): THexobject | null {
  return (tile as ServedTile | undefined)?.hiddenObject ?? null;
}
