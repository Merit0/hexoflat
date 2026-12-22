# Dimension lifecycle specs

> Battle cases, `combat/*` specs and battle hooks named below were deleted in B-1; they last exist at `f1593dbf`.

## Dimension lifecycle (D6, 2026-11-22)

`hero/dimensions.spec.ts` uses DimensionItemsFeature / CampingMapPage / DimensionItemsComponent. Normal factory GLOOM/SPARK bases and the authored ALIEN Last Verdict unique retain their entire token through real equipment drag, Earth/Underworld gate actions, reload and trader sale/buyback. Assert the complete stored token and visible dimension labels, not just the generic item key or family. `getInventoryToken(tokenId)` is a read-only owned-inventory hook; use exact token ids. `grantUniqueTokenItem` is guarded and uses the normal authored factory plus existing DEV_SET_INVENTORY fixture pipeline. Keep fixture seed independent of source id: source ids encode parts and the engine rejects seed disclosure. No Heaven location or new production unique drop rule is added.

Run with `sh scripts/pre-push-e2e.sh e2e/hero/dimensions.spec.ts --workers=2 --retries=0`. Final acquisition/portal verification also includes `hero/loot-chest.spec.ts`, `camp/return-portal.spec.ts` and `slow/hero/token-look.spec.ts` with E2E_INCLUDE_SLOW=1. Keep specs selector-free, locators in the component, public Feature methods wrapped in steps, and wait for active-board readiness/inventory settling before reload assertions. Read hooks may serialize owned reactive tokens; never use structuredClone directly on a Vue proxy.

Hero base crit (2026-11-23): every hero strike has a 5% base crit chance. `prepareCritTarget` chooses a real roll < 2%, so in `combat/equipment-crit.spec.ts` a plain weapon now crits ×2 (damage 4). Other combat specs check hero strike damage only by relation (`toBeLessThan`), never an exact value; keep it that way, or arrange the roll through a fixture.

Hero base crit override (2026-11-23, Oleh): when a combat spec's flow depends on who kills first, fix the base chance in that spec only with the server battle fixture `{ kind: 'hero-base-crit', heroBaseCrit: 0 }` (after the battle starts, before the hero strikes), never with an env variable. There is no web hook for it yet: add one to `battle-hooks.ts` (and a local type in `test-api.types.ts`, no engine import) when the first such spec appears. Audit 2026-11-23: no current spec needs it, because each strikes once, a crit (4) does not kill a fresh warrior (5) or king (13), and an archer (2) dies to a plain hit too.

- Hands (2026-11-24): `SwapHandsFeature` (`openCampHolding`, `dragToHand`, `verifyHands`, `swapInBattle`), `VerifyToolActionFeature.verifyToolShown(itemKey)` checks the sprite on the map tool hex; `EquipmentBlockFeature.start` and `EquipmentCritFeature.start` take an optional hand slot.
