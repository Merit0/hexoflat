# Adding a command

## Adding a new command — the full recipe

All game-state changes go through validated commands that produce domain events. There is no other legal path.

1. **Zod schema** in `src/commands/hex-engine-commands.ts`. Follow the existing shape exactly:

   ```ts
   export const MyThingCommandSchema = z.object({
     type: z.literal('MY_THING'),
     payload: z.object({ heroId: z.string() /* ... */ }),
   });
   export type MyThingCommand = z.infer<typeof MyThingCommandSchema>;
   ```

2. Add it to the `HexEngineCommand` union **and** to the `HEX_ENGINE_COMMAND_SCHEMAS` record in the same file. Both — the record is what `applyCommand` parses against.

3. **Handler** as a `case` in `src/commands/apply-command.ts`. The switch is exhaustive via `assertNever` — a missing case is a type error, which is intentional.

4. **Emit domain events**, do not just mutate. Events are the output contract: the renderer, the event log, replay and (later) multiplayer sync all read them. A command that changes state without emitting an event is a bug even if the screen looks right.

5. **Pure functions for the actual rules**, in a domain folder (`src/battle/`, `src/squads/`, `src/hero-movement/`, `src/map/`). The `apply-command.ts` case should orchestrate, not compute. See `src/battle/threat.ts` for the shape to copy.

6. **Unit tests without Pinia**, colocated as `*.test.ts`. If a test needs a store, the logic is in the wrong layer.

Current commands, for reference (engine `applyCommand`; player commands such as `SHOP_*` live in `PLAYER_COMMAND_SCHEMAS`): `START_HEX_ACTION`, `FINISH_PENDING_ACTIONS`, `WORLD_TICK`, `ADD_RESOURCE_SPAWNER`, `MOVE_HERO`, `CROSS_EXIT`, `KNOWLEDGE`, `SACRIFICE_TO_SKILL`, `RESET_SKILLS`, `OPEN_PORTAL`, `ENTER_PORTAL`, `BATTLE`.

`APPLY_EFFECTS` is handled by `effects/apply-effects.ts` and validates its whole batch with `ApplyEffectsCommandSchema`. Keep it out of `HEX_ENGINE_COMMAND_SCHEMAS` and `PLAYER_COMMAND_SCHEMAS`, which are read by the client gateways.

**Web Vitest reads engine `src`** through the test alias in `apps/web/vite.config.ts` (REQ-GEN-FOG-04). Web typecheck, the web build, the API and e2e import the built `packages/engine/dist` (git-ignored). `pre-push-e2e.sh` and the Playwright webServer rebuild it; for a direct web typecheck or API run, run `pnpm build` in `packages/engine` first.

Skills and portals follow the same recipe: pure rules in `src/skills/` and `src/portal/` (e.g. `resolvePortalCost`, `applySacrifice`, `getSacrificeOptions`), amounts and prices are computed by the engine from state and **never** read from the command payload. Additive `KnowledgeState` fields (like `skillProgress`) use `.default(...)` and need no `CONTENT_VERSION` bump.

Will capacity (W0, 2026-11-10): a new hero starts full at 50/50 (`KNOWLEDGE_RULES.startingWill`/`capacity`). Capacity is stored per hero in `knowledge.capacity` and computed only by `willCapacityOf(modifiers)` (`knowledge/math.ts`, base + modifiers); gear passes `HeroStats.maxWill` there through `syncEquipmentWill` (A02); future skill sources must also pass modifiers there and must not refill Will on a raise (clamp `current` on a drop, like `HeroModel.setMaxHealthBonus`). Tests that count Will down from a fresh hero start at 50; `boards/will-budget.test.ts` (REQ-BOARD-008) guards that a cave round trip (up to 38) fits the capacity.
