---
name: hexoflat-engine
description: Rules and step-by-step recipe for working inside packages/engine — adding or changing game commands, domain events, game rules, content schemas, randomness, and snapshots. Use whenever a task touches packages/engine/**, adds a new game mechanic or rule, mentions applyCommand, domain events, CONTENT_VERSION, seeded RNG, or asks where a piece of game logic should live.
---

# Working inside `packages/engine`

`packages/engine` is the authoritative rules layer. It is the only place in the repo where game rules may live.

## The one hard constraint

**The engine must stay importable with zero dependencies on Vue, browser APIs, NestJS, or the database.**

Concretely, none of these may appear in `packages/engine/src/**`:

`window`, `document`, `localStorage`, `setInterval`/`setTimeout` for game timing, `import ... from 'vue'`, `import ... from 'pinia'`, anything from `@nestjs/*`, anything from `drizzle-orm`, `Math.random()` (see Randomness below).

If a change appears to require one of these, the change belongs in `apps/web` or `apps/api` instead. Say so rather than adding the import.

## Why this matters (do not treat it as style)

Every rule that lives in the engine is automatically available to the server for authoritative co-op validation, lands in replay and snapshots, and is testable without Pinia/jsdom/a browser. Every rule that leaks into a Pinia store is a rule that has to be written a second time for the server, or that permanently pins the game to single-player.

## Randomness

`Math.random()` is banned in engine rules. Rules take an injected generator:

```ts
import { pickRandom, type RandomNumberGenerator } from '../utils/random';
```

Reason: identical inputs plus identical seed must reproduce identical outcomes, or replay, snapshots and authoritative co-op validation all break. Rules already written this way: `src/quests/trail.ts` (seeded generator), `src/world/cell-entry.ts`.

Never widen a rule's signature to call `Math.random()` internally "just this once" — pass the generator in.

## Content

Content (heroes, cards, enemies, items, statuses, maps, scenarios) is data, validated with Zod, versioned, and kept separate from runtime state. It lives in `src/content/`.

- Schemas: `content-schema.ts`. Content files: `*.content.ts`. Registration: `content-map.ts`, `index.ts`.
- Display strings are **i18n keys**, never literal text — the engine is language-neutral and `apps/web` resolves them through vue-i18n against `src/locales/{uk,en}/content.json`.
- `enter.locationKey` in `content-schema.ts` is a plain `z.string()` on purpose: `LocationKey` lives in `world-map-registry.ts`, which pulls in rendering code, and content must stay framework-agnostic.
- Token type keys are content-checked strings, not a TS union: a new type is one content entry, a sprite file and i18n strings. `HEXOBJECT_KEYS` holds only keys code names; elsewhere use `contentKey('…')`. See `references/token-types.md`.
- Prefer capability fields over key checks. Example already in the codebase: any object carrying a `heal` field is a valid `USE` target, so adding a new healing object needs no `hexobjectKey` branch anywhere.
- Write a schema only when a near-term consumer exists. A schema nobody reads is an unverified guess frozen into code.

## `CONTENT_VERSION` and snapshots

`CONTENT_VERSION` (`src/content/content-version.ts`, currently `3` since DA5a-2) gates save compatibility. Client world projections and standalone snapshots require the current content version. Stored world documents follow the stale-board contract in `references/server-world.md`.

**No old save formats (Oleh 2026-12-07).** Saves are reset. Never add a legacy reader, upcaster, schema preprocess or conversion for an old shape; an unknown or old format fails with a clear error. L0a.3 removed the shared save readers (`docs/architecture/TRANSITIONS-PLAN.md` §2). Pinned delve plans use current data with their recorded board pipeline version.

Rule of thumb:

- **Shape change** (new or removed field, new meaning) → change the schema and its writer; tests cover only the new shape.
- **`CONTENT_VERSION` bump** → only with Oleh; say so explicitly in the summary.

`serializeState` also writes a SHA-256 checksum over `{version, map, heroes}`; changing what goes into that object changes the checksum shape. Test the new payload only.

## Where things live (`packages/engine/src/`)

| Folder                                          | What                                        |
| ----------------------------------------------- | ------------------------------------------- |
| `commands/`                                     | Zod commands, `apply-command.ts`            |
| `aggregates/`                                   | player aggregates and their command schemas |
| `world/`                                        | server world, travel, presence, croupier    |
| `content/`, `dimensions/`                       | Zod content, versions, `DIMENSIONS`         |
| `boards/`, `map/models/`                        | the board: no tokens, no content (ESLint)   |
| `board-creator/`                                | builds the cells of a board, no tokens      |
| `board-setup/`                                  | drawings and recipes built into a board     |
| `map/`, `registry/`                             | board model, object rules, registries       |
| `delves/`, `effort/`, `game-day/`               | cave entrances, effort steps, 500 Will day  |
| `squads/`, `combat/`                            | squad tokens, hearts and shields            |
| `hero-movement/`, `skills/`, `knowledge/`       | steps, Path skills, Will and Hall           |
| `inventory/`, `containers/`, `chests/`, `loot/` | items, opening, loot rolls                  |
| `tools/`                                        | the list of an actor's tools                |
| `token-interaction/`                            | two tokens → actions → command → portal     |
| `tokens/`, `trade/`                             | minted tokens, equipment, traders           |
| `quests/`                                       | quest board, offers, Seeker cards           |
| `utils/`                                        | seeded RNG, hashing, `assert-never`         |

## Topics: read on demand

Read only the file of the topic you touch. Paths are relative to this skill.

| Topic                              | File                                 | Read when                                                                                                                        |
| ---------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Adding a command                   | `references/new-command.md`          | you add or change a command or event, a skill/portal rule, or Will capacity; also after any engine edit that web or e2e must see |
| Dimensions and token type          | `references/dimensions.md`           | you touch `dimension`, sharing, base items, `tokenType`, `DIMENSIONS`, saved-family readers                                      |
| Prices and traders                 | `references/trade.md`                | you touch `coinPrice`, `src/trade/`, traders, refresh, discounts, buyback                                                        |
| Battle and squads                  | `references/battle.md`               | you touch `src/squads/` or restore the deleted battle                                                                            |
| Inventory and stash                | `references/inventory-stash.md`      | you touch `src/inventory/`, transfers, chests of the camp stash                                                                  |
| Player aggregates and server world | `references/server-world.md`         | you touch `src/aggregates/`, `src/world/`, presence, travel, projections and reach of the world                                  |
| Quests and game day                | `references/quests.md`               | you touch `src/quests/`, `src/game-day/`, the quest board, offers, Seeker cards                                                  |
| Map placement and destinations     | `references/map-destinations.md`     | you place, remove, move or change a token (command layer), ask can stand / can place, change a destination                       |
| Containers, loot and graves        | `references/loot-containers.md`      | you touch `src/containers/`, `src/loot/`, `src/chests/`, graves, battle collection                                               |
| Item tokens                        | `references/tokens.md`               | you touch `src/tokens/`, minting, sprites, names, uniques, token storage, secrets                                                |
| Equipment core and content rules   | `references/equipment.md`            | you touch the attribute registry, its content rules, caps, `resolveHeroStats`, crit, the strike pipeline, hands                  |
| Each attribute (A01–A10)           | `references/equipment-attributes.md` | you touch sight, Will, Deft Hands, Smart Step, Wisdom, Trophy, heal on block, block sides                                        |
| Board generator and delves         | `references/boards-delves.md`        | you touch `src/boards/`, `src/board-creator/`, `src/board-setup/`, `src/delves/`, `content/delves/`, `src/effort/`               |
| Token types from content           | `references/token-types.md`          | you add a token type, touch `HEXOBJECT_KEYS`, `contentKey`, `hexobjectKeySchema`, content records or `TOKEN_*` checks            |

## Checklist before finishing

- [ ] New command has: schema, union entry, `HEX_ENGINE_COMMAND_SCHEMAS` entry, `apply-command.ts` case
- [ ] Command emits domain events, not just mutations
- [ ] Rules are pure functions; `apply-command.ts` only orchestrates
- [ ] No `Math.random()` — generator injected
- [ ] Tests run without Pinia or jsdom
- [ ] After `vi.doMock`, `await` each dynamic `import()` in turn. `Promise.all` of imports resolves the mock queue several times, and a pending `doUnmock` can remove a mock that another import needs (TEST-STABILITY-01)
- [ ] `CONTENT_VERSION` not bumped without Oleh; only a genuinely breaking change may ask for it
