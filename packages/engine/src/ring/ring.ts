export interface RingPlace {
  readonly columnIndex: number;
  readonly rowIndex: number;
}

function samePlace(a: RingPlace, b: RingPlace): boolean {
  return a.columnIndex === b.columnIndex && a.rowIndex === b.rowIndex;
}

export function standsInRing(places: readonly RingPlace[], wanted: RingPlace): boolean {
  return places.some((place) => samePlace(place, wanted));
}

export function turnsInRing(
  places: readonly RingPlace[],
  from: RingPlace,
  wanted: RingPlace,
): boolean {
  return standsInRing(places, wanted) && !samePlace(from, wanted);
}
