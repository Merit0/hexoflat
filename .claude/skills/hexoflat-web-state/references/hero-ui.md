# Hero UI, skills, hover card, cursors

## Worked example: the skill tree

- Rules and numbers live in the engine (`packages/engine/src/skills/`: statuses, sacrifice options, previews' maths). The web view-model `composables/skill-tree-view.ts` only shapes them for the UI — `buildSkillTreeView`, `findSkillNode`, `previewSacrifice` call engine functions and never recompute a price, status or option amount.
- User intent goes `component → emit → store action → knowledge-controller → applyCommand`: `hero-store.sacrificeToSkill` / `resetSkills` are the only funnel (`SACRIFICE_TO_SKILL`, `RESET_SKILLS`). Hovered option, selected node and "confirm reset" are component-local refs, not store state.
- Shared presentation data used by both the tree and the item tooltip (icons, school colors) sits in `components/gui/icons/skill-presentation.ts`, not inside a scene folder, so `components/gui` never imports from `a-game-scenes`.
- Texts looked up by id (`heroDetails.tree.node.<id>.*`) are invisible to the literal-`t('…')` scan; they are registered for the orphan-key test in `i18n/locale-keys.ts` (`collectSkillTreeLocaleKeys`). New id-driven keys need the same treatment.

## Worked example: the hex hover card

Quest hover comes from `quest-field-area.vue` through `use-hex-hover-info.ts`. The shared `hex-info-tooltip.vue` reads quest objects and renders the pure view model from `services/hex-info/build-hex-info.ts`. Gear cards show the name, description, and token type. A unique item uses the first authored `tokenDescription` line and other items use the catalogue text. Battle uses `battle-hex-info-tooltip.vue`. World token hover returns with the corresponding token groups. Keep referenced `hexInfo.*` i18n keys visible to the locale tests.

## Will and skills on the server (D2, 2026-11-09)

**Hero progress has one source (board-domain P1b).** `GET /heroes/me` returns only the profile `{ id, name, origin, createdAt }` (engine `HeroProfile`). Health, steps and kills on the web come only from the progress aggregate: `applyProgress` feeds `bindHealthListener` / `bindKillsListener` / `bindStepsListener`, and `heroStore.applyHealth` sets the max to `HERO_BASE_HEALTH` like the server and flips `progressReady`. Until then `useHeroDetails` returns `hearts`, `steps`, `scout` and the victories value as `null` and the Hero tab shows `heroDetails.loading`; never show a default such as 3/3. Never count a step locally (`HeroModel.makeStep` is gone); attack and defense on screen come from the equipment (`resolveHeroStats`). Web tests that bind these listeners reset them in `afterEach` (`resetHero()`), because the listeners are module-wide.

`hero-store.knowledge` is a mirror of `inventorySession.knowledge`, filled by `applyProgress` (bound with `bindKnowledgeListener` in `loadKnowledge`). Knowledge actions, skill sacrifice/reset and dev Will go through `knowledge-controller.ts` -> `ensurePresence` + `sendProgress` and wait for the server. A hex action or a portal runs locally on a copy of the knowledge; if it spent Will, `SPEND_WILL` follows and the server's state replaces the copy. A step is always a server command, also in the free camp (the server keeps where the hero stands). Never write a knowledge value from a component or store; for fixtures use `pushKnowledgeFixture`. Web unit tests that move the hero or spend Will mock `@/services/player/player-socket` with `fakePlayerSocketModule()` and call `seedFakeSession(heroId, { will, skills })`; keep the mock factory free of imports of `inventory-sync` (a circular import hangs the test).

## Cursors

- Three custom cursors in `apps/web/public/cursors/app-cursor/`, wired only in `apps/web/src/assets/global.css`: `cursor-default.svg` for everything (including clickable things — there is no separate pointer cursor), `holy-cursor-open-hand-plane.svg` on hover over draggable things, `holy-cursor-grab-hand-plane.svg` while pressed / dragging.
- Make an element draggable-looking by adding the `cursor-grab` class (inventory and equip tokens do). Do not write `cursor: grab/grabbing` in scoped styles: the global rules are `!important` and win anyway.
- A drag that leaves the element keeps the closed hand via `html.is-grabbing`, toggled in `startInventoryDrag` / `resetInventoryDragState` (`composables/use-inventory-drag.ts`). A new pointer-based drag must toggle the same class.
- All three SVGs must stay the same size (48×48), share the same `viewBox` (`0 0 32 32`, one coordinate system) and the **same hotspot** (`3 0`). A different size, viewBox or hotspot makes the image jump when the cursor switches.
- The layered Inkscape source (all three hands as layers, with the dark outlines) is `apps/web/cursor-sources/app-cursors.inkscape.svg` — edit that, never the files in `public/`. To export: per cursor keep only its visible layer, delete hidden layers/images (`display:none` still gets downloaded), and downscale the embedded raster to ~250 px. A multi-MB cursor loads lazily on first hover and the browser shows its tiny native cursor until then; shipped cursors should be ~100 KB each.
