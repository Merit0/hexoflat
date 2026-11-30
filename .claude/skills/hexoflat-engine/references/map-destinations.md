# Map placement and destinations

## Map placement and action destinations (2026-11-15)

Use `map/object-placement.ts` for eligible empty placement or explicit expected-key replacement; inject seeded RNG and actor occupancy. Preserve fog/reservations. Quest target maps belong to `QuestDefinition.mapObjectPlacement`, not portal key branches. `map/object-transition.ts` resolves `actions[action].destination` with legacy `enter` compatibility and validates voluntary entry. Destination handlers retain separate persistence/rules; watcher ambushes do not pass through voluntary-action validation. World gates permit distance <= 1 for compatibility; quest/squad require exactly 1.
