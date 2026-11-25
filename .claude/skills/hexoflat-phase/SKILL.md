---
name: hexoflat-phase
description: How work is executed in this repo — one planned phase per chat, on the branch Oleh checked out, characterization tests before refactoring, no commits by the agent, and progress recorded in the plan's journal. Use at the start of any task that references a phase from docs/GAMEPLAY-VERTICAL-SLICE-PLAN.md, docs/MIGRATION-PLAN.md, docs/refactoring/GOD-CLASS-REFACTORING-PLAN.md or docs/WORLD-MAP-BOARDS-PLAN.md or docs/BOARD-GENERATOR-PLAN.md or docs/shop/SHOP-PLAN.md, or any multi-step refactoring or feature task in this repo.
---

# How work is run in hexoflat

## Planning docs

| Doc                                              | What it covers                                                                                                                                                                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `docs/GAMEPLAY-VERTICAL-SLICE-PLAN.md`           | Gameplay content and tactical mechanics — the active track                                                                                                                                                                     |
| `docs/refactoring/GOD-CLASS-REFACTORING-PLAN.md` | God Class diagnosis, phases G0–G6, and the target store contract in Part 6                                                                                                                                                     |
| `docs/WORLD-MAP-BOARDS-PLAN.md`                  | Location maps: static drawings, dungeon assembly from chunks, in-game editor — phases C0–C4                                                                                                                                    |
| `docs/BOARD-GENERATOR-PLAN.md`                   | Board generator: 6-stage pipeline, part registries, measurer, atlas — phases V0–V7                                                                                                                                             |
| `docs/SKILL-TREE-V2-PLAN.md`                     | Skill tree v2: three schools, Will sacrifice into skill bars, Teleport skill — S1–S5 done                                                                                                                                      |
| `docs/BATTLE-SYSTEM-PLAN.md`                     | Battle system v2.1 pilot: squads as creature tokens on the dungeon map (B6b: `docs/battle-system/B6B-SQUADS-AS-TOKENS-PLAN.md`), generated battlefield, engine battle — phases B0–B8 (audit: `docs/battle-system/B0-AUDIT.md`) |
| `docs/MIGRATION-PLAN.md`                         | Infrastructure phases (1–10 done; 11–12 deliberately paused)                                                                                                                                                                   |
| `docs/shop/SHOP-PLAN.md`                         | Camp trader shop: server-held buy/sell/buyback with coins, Will-priced goods refresh, board = unique trader top + the stash BAG — phase SG (server stash proximity bug) then SH0–SH6 (planned)                                 |
| `docs/stash/stash-board-spec-doc-ref.md`         | Hero stash board (done S1–S6) — the reference for any board that replaces the right panel                                                                                                                                      |
| `docs/design/*.md`                               | Scout reports — design inspiration only, never a source of copied names/text/art/balance                                                                                                                                       |

## The rules

**One phase per chat.** Do not mix phases in one conversation. If a task turns out to need work from another phase, say so and stop rather than silently widening scope.

**The branch is Oleh's.** Work on the branch Oleh checked out. Never create or switch a branch.

**Never run or offer `git commit`.** Oleh commits. Hand over a ready commit title and body.

**One extraction per step** during refactoring, so Oleh can commit it separately and a regression can be bisected to a single move.

**Characterization tests first.** When changing existing behaviour-bearing code, write tests that pin the current behaviour _before_ moving anything. Never mix a refactor and a behaviour change in the same step — otherwise it is impossible to say what broke.

**Record progress in the plan's journal.** Add a row to the journal file of the plan (dungeon work: `docs/architecture/DUNGEON-GENERATOR-JOURNAL.md`) and mark the phase as done in the plan: `[DONE — date]` in its heading, or the status table. Update any before/after table in that doc. The plan file is the source of truth for what is done. Never record progress in `CLAUDE.md`.

## Scope discipline

These are the failure modes that have actually cost this project time:

- **Rules outside the engine.** The old `combat-store.ts` lived outside the command pipeline until B6 deleted it. New battle and squad rules go to `packages/engine/src/battle/` or `src/squads/`, within the current B-phase only.
- **Grandfathering instead of fixing.** `KNOWN_CYCLE_FILES` in `eslint.config.js` records reviewed legacy cycles. Adding a file to it to silence a new error converts "we will fix this" into "this is now the architecture".
- **Raising a threshold to pass lint.** The size/complexity limits are pinned to measured maximums. Trip one → split the code, not the limit.
- **Extracting without wiring up.** Three composables once sat with zero importers while their logic stayed duplicated inline. Always verify the new module is actually imported and the old copy is deleted.
- **Refactoring with no consumer.** Reshaping code (or writing a schema) with no near-term user is speculative design. Prefer letting real feature work pull the shape out.

## Definition of done

- [ ] Scope stayed inside the one phase
- [ ] No branch created, no commit made
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` pass; no threshold raised
- [ ] No new import cycle
- [ ] Behaviour unchanged, unless the task was explicitly to change it
- [ ] Plan marked done with refreshed numbers; journal row added
- [ ] Project skills (`SKILL.md` or `references/`) and the one phase line in `AGENTS.md` updated with what this feature added or changed

## Originality constraint (applies to all content work)

The game is inspired by general tactical dungeon-crawler concepts, including Frosthaven, but must not copy names, characters, story, texts, artwork, terminology, or balance. All mechanics, worldbuilding, classes, enemies, abilities, scenarios and visual assets must be original. The scout reports in `docs/design/` are input for reasoning, never a source to lift from.
