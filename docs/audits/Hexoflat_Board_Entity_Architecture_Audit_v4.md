# Hexoflat — Board Entity Architecture Stability & Extensibility Audit v4.0

**Audience:** Claude Code acting as Principal Software Architect / DDD reviewer / SDET.  
**Scope:** Board domain entity and intrinsic spatial primitives ONLY.  
**Mode:** Evidence-based, read-only audit; no implementation.  
**Supersedes:** v1 through v3 audit instructions for this task.

## Execution contract

Run BASELINE by default. Run RECHECK only on request after the owner has made or approved fixes. Both modes are read-only for repository code. The optional temporary experiments below use existing local tools outside tracked source. Do not implement fixes or ship a new realm. Write one new Markdown report in Ukrainian per run, preserving code identifiers. Use docs/architecture/audits/board-<mode>-<short-sha>.md or return text if writing is unavailable. Never overwrite an earlier baseline. This file is standalone.

## 1. Mission and authority

Determine whether Board is a stable, coherent, independently usable domain entity whose core can remain unchanged as new board shapes, generation strategies and supported structural expansion operations are introduced. Do not equate passing tests with architectural correctness. Explicitly challenge any knowledge of tokens or other gameplay concepts.

Read repository instructions and the Hexoflat Master Design & Implementation Guide v1.0, especially sections 15, 17, 18, 20, 27 and 31. The guide is the canonical game-design contract; it does not prescribe a concrete Board class. The owner explicitly defines the scope of Board for this audit as intrinsic space, not token storage, token placement, occupancy or gameplay rules. This is a local responsibility boundary, not a claim that all board games must use this model. Flag contradictory repository contracts or established design decisions; do not silently override them.

The target is stable core, extensible capabilities, not a guarantee of eternal API stability or support for every conceivable geometry. Do not introduce layers, interfaces, inheritance, plugins, ECS, event sourcing, CQRS or generic topology abstractions merely to satisfy a design principle.

## 2. Scope gate and execution safety

IN: Board identity, equality, spatial membership, coordinate and shape contracts, intrinsic geometry/topology, bounds, structural invariants, construction, structural change if required, public API, direct/transitive dependency boundary, and Board-specific tests. Inspect generators, callers, DTOs and nested types only insofar as necessary to establish the Board contract and boundary evidence.

OUT: auditing or redesigning Token, Hero, Item, occupancy, placement, combat, AI, movement legality, UI, fog, terrain gameplay, world rules, persistence architecture and other systems. Report their coupling to Board as a Board finding only. A reverse dependency (consumer uses Board) is not itself a violation. Do not propose redesign of those systems; a conceptual external responsibility is enough.

Do not change source, tests, schemas, dependencies, save data or design documents; do not install packages, create commits, switch branches, clean the working tree or run destructive commands. Run existing safe Board-related tests/type checks only after inspecting scripts for side effects. If needed, use isolated in-memory experiments with existing tooling that leave the repository unchanged. Record commands, outcomes and limitations. Only create the requested audit report in an agreed docs location or return it as text. Stop before implementation.

## 3. Target hypothesis and ownership

Board represents an identified spatial structure. Its intrinsic facts are which positions/cells belong to it, their valid coordinate convention and structural adjacency, and any intrinsic shape or topology constraints. Identity, cell membership, topology and bounds are concepts, not mandatory fields or classes. Geometry can be delegated to pure primitives. Bounds/shape labels may be derived rather than stored. A Board without any gameplay objects must be valid; a Board with zero cells is a separate policy question. Connectedness, finite size, holes, negative coordinates, mutation and cell identity must follow the actual contract, not arbitrary assumptions.

External generators and shape algorithms can supply candidate intrinsic structure to Board's validated construction API. Structural edits, if supported, must be controlled and preserve invariants. An immutable Board can support expansion by producing a validated replacement with explicit identity semantics. Board need not implement random generation, a strategy registry, or a method for each shape. Do not introduce alternate coordinate systems or topologies unless justified.

Dependency direction: external consumers/generators -> Board -> intrinsic spatial primitives. A neutral coordinate or BoardId can be shared without importing gameplay entities. Distinguish shared structural primitives from an overly broad shared module that leaks gameplay dependencies.

## 4. HARD GATE G1 — Board dependency and responsibility boundary

For this owner's strict Board contract, knowledge of gameplay tokens is a FAIL when it is semantically owned by Board, regardless of type system tricks or dependency inversion. Analyze each occurrence individually; do not conclude from names alone. A token reference in a comment or a consumer test is not a production dependency. A lexical token unrelated to gameplay is not a violation. A neutral generic used solely for legitimate structural data may be fine; a generic token container is not. A DTO composed outside Board is not automatically a Board violation. A structurally neutral cell containing a coordinate is not a token.

### 4.1 Mandatory dependency inventory

- Enumerate every Board field, constructor/factory argument, getter, public/private method, generic parameter/constraint, base class, implemented interface and returned/thrown type.
- Follow nested Cell/Topology/Shape types, barrel exports, aliases, mapped types and reachable runtime dependencies; distinguish runtime, type-only and semantic coupling. Resolve actual imports and reexports, not just grep hits. Identify cycles and transitive paths into gameplay.
- Inspect callbacks, injected strategies, event subscriptions/emissions, metadata, object bags, serialization/mapping boundaries and externally accessible references. Identify hidden token knowledge even without imports (e.g. `Map<CellKey, string[]>` that stores token IDs).
- Identify callers only to establish what Board is actually responsible for and whether consumer use forces its shape. Do not audit caller internals beyond this evidence.
- For every suspect link record source symbol, exact file:line, dependency target, direction, semantic purpose, canonical owner, necessity for a completely token-free board, and change impact if a token type or rule changes.

### 4.2 Classification rules (strict local contract)

| Evidence                                                                                | Verdict under strict Board boundary                                                                        |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `Token[]`, `TokenId[]`, `TokenType`, `IToken`, token-derived state owned by Board       | FAIL: gameplay knowledge / ownership; type-only imports count                                              |
| `addToken`, `moveToken`, `removeToken`, `getTokensAt`, `isOccupied`, placement legality | FAIL: nonintrinsic responsibilities                                                                        |
| `Cell.tokenId` / token collection nested within Board-owned state                       | FAIL: indirect semantic coupling                                                                           |
| `Board<T>` storing token payload or generic entities                                    | FAIL if actual role is gameplay storage; generic syntax does not excuse it                                 |
| Board emits token lifecycle event or accepts callback specifically deciding token rules | FAIL: semantic coupling                                                                                    |
| Board structural resize calls token relocation/removal                                  | FAIL: cross-domain responsibility; report structural change coordination gap without redesigning consumers |
| `BoardId`, coordinate, cell membership, structural adjacency                            | PASS if semantically neutral and correctly implemented                                                     |
| Token/consumer references Board or shared coordinates, external adapter composes data   | Not a Board defect by itself                                                                               |
| Neutral structural event or generic shape input                                         | Assess actual semantics and necessity; not automatically a defect                                          |
| Unresolved alias, opaque payload, disputed ownership                                    | NOT VERIFIED / DESIGN DECISION REQUIRED, never silently PASS                                               |

### 4.3 Required reasoning for each finding

Apply SRP (reason to change), OCP (token additions should not change Board), cohesion/coupling, DDD ownership and invariant boundaries, dependency direction (including DIP where applicable), information hiding, and substitutability only if relevant. Explain the causal link rather than listing acronyms. A dependency on an interface can still violate SRP/ownership even if DIP is satisfied. Direct coupling does not automatically imply a SOLID violation in every architecture; here it is a violation of the explicitly chosen Board responsibility when it introduces token knowledge.

Severity: P0 only for evidenced structural/data corruption or comparable critical impact; P1 by default for confirmed gameplay responsibility boundary breaches with significant architectural impact; P2 for incidental unnecessary coupling with limited impact; P3 for style only. **Any confirmed token semantic ownership/coupling fails G1 independently of severity.** Do not inflate severity from an import alone. If current repository deliberately defines Board as gameplay container, report a design conflict and failing target gate; do not claim a universal DDD error or silently rewrite it.

Mandatory proof: instantiate and exercise Board with no tokens, occupancy, UI, game context, service locator or gameplay engine. Trace whether new gameplay token types, changed token behavior or removed token modules require Board changes. A passing runtime test alone is insufficient if static or semantic coupling remains. Report exact missing evidence.

## 5. Architecture checklist (apply to every applicable item)

Use PASS / FAIL / PARTIAL / NOT APPLICABLE / NOT VERIFIED. Each row needs evidence and reason; N/A requires justification. No check passes merely because a pattern name appears in code.

| ID  | Check                      | Required evidence                                                                                                                 |
| --- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| A01 | SRP and domain vocabulary  | One coherent spatial responsibility; every member justified by intrinsic structure                                                |
| A02 | OCP                        | New supported shape/generator uses existing contract; no core switch or branch per shape                                          |
| A03 | LSP                        | If subtypes exist, same preconditions/postconditions/invariants, no surprising exceptions; otherwise N/A                          |
| A04 | ISP                        | Small coherent API; no consumer forced to depend on unrelated operations; no interface proliferation                              |
| A05 | DIP / dependency direction | Intrinsic primitives only; no concrete external generation, UI, gameplay or infrastructure dependency                             |
| A06 | DDD entity identity        | Stable ID/equality/lifecycle; distinguish shape equality from entity equality and Board from value objects                        |
| A07 | Cohesion and coupling      | Inspect field/method interactions, import graph and reasons to change; enforce G1                                                 |
| A08 | Encapsulation              | No leaked mutable collections, nested cells, inputs or outputs; readonly typing alone insufficient                                |
| A09 | Ownership and derived data | Canonical membership; redundant indexes/bounds/count consistent or recomputable                                                   |
| A10 | Design by Contract         | Preconditions, postconditions, return/error semantics, unsupported cases explicit                                                 |
| A11 | Composition vs inheritance | No unnecessary board subclasses or base class hooks; assess existing implementations fairly                                       |
| A12 | KISS/YAGNI/DRY             | No speculative abstraction, duplicate coordinate math or validation; no forced design patterns                                    |
| A13 | Public API stability       | Consumer contracts independent of storage representation; identify breaking changes and migration cost                            |
| A14 | Coordinate correctness     | Explicit canonical system, validity/equality/keying; negative, fractional, NaN, infinity, overflow as applicable                  |
| A15 | Cell uniqueness/membership | Exact lookup; duplicate inputs handled per contract; no phantom cells                                                             |
| A16 | Shape & bounds             | Irregular boundaries/holes/sparse coordinates as supported; bounding envelope != membership                                       |
| A17 | Topology                   | Structural neighbors valid; symmetry if undirected; no phantom/self/duplicate edges unless contract permits                       |
| A18 | Geometry semantics         | Distinguish geometric distance from path distance; coordinate conversions and ordering as promised                                |
| A19 | Construction               | All paths establish invariants; no partially invalid instances; avoid aliasing candidate inputs                                   |
| A20 | Generation extensibility   | External deterministic or seeded generation provides structure; no hardcoded generator knowledge in Board                         |
| A21 | Structural growth          | If supported, append/extend/remove/merge semantics, stable coordinate references and identity rules; no partial mutation          |
| A22 | Edit validation            | Invalid or conflicting edits rejected or handled explicitly; atomic change and derived state consistency                          |
| A23 | Purity & determinism       | Intrinsic reads do not mutate canonical state; no hidden randomness, clocks or global context                                     |
| A24 | Rehydration boundary       | If applicable, structural round-trip and validation; no ORM/transport dependency in Board itself                                  |
| A25 | TypeScript integrity       | Strict types, no unchecked casts/any bypasses, unsafe mutable aliases or circular imports                                         |
| A26 | Complexity & scale         | Analyze creation, lookup, neighbors, bounds and structural edits for realistic sizes; measure if feasible, no invented thresholds |
| A27 | Independent testability    | Headless tests with no game fixtures, network, browser or DB                                                                      |
| A28 | Architecture fitness       | Existing enforceable dependency/contract regression checks; suggest minimal missing checks only                                   |
| A29 | Change locality            | Explicit files/contract changes required per future scenario; no unnecessary core edits or consumer churn                         |
| A30 | Design compliance          | Guide's rules/UI separation and owner scope respected; no invented gameplay mechanics                                             |

## 6. Invariants and structural contracts

For each invariant, identify the enforcing code and actual test or gap. Check all creation/mutation/rehydration paths, including direct references and bypasses.

- I01 identity stable according to contract; I02 member coordinates valid/canonical; I03 unique canonical cell membership; I04 exact lookup agrees with collection.
- I05 neighbors are valid members; I06 symmetric when undirected; I07 bounds/shape agree with members, including supported holes; I08 creation paths share invariant enforcement.
- I09 external mutation cannot corrupt canonical structure; I10 structural edits preserve invariants and reject atomically where required; I11 derived caches/indexes stay coherent; I12 reads do not mutate canonical state.
- I13 equivalent inputs give equivalent geometric results; I14 Board functions without gameplay objects or dependencies; I15 no ownership of gameplay facts/rules; I16 supported edits preserve identity/reference semantics or explicitly define replacement; I17 invalid generated data cannot bypass Board validation; I18 external inputs cannot mutate Board after construction.

Do not require zero-cell validity, connectedness, a particular hex orientation, dynamic edits, stable iteration order, per-cell IDs, arbitrary topology, merge or shrink if not part of the accepted product contract. Mark conditional tests N/A or design decision required, not PASS by assumption.

## 7. Mandatory future-change stress tests

For each scenario: state supported requirement or hypothetical; trace current extension path; list files/symbols and changes needed in Board core, external code, existing consumers and tests; specify new public contract changes (if any); give proof by existing tests, safe isolated experiment, or static trace clearly labelled; mark PASS/FAIL/PARTIAL/N/A/NOT VERIFIED. A conceptual sketch alone is not executed proof. No source changes during audit.

| ID  | Scenario                                                             | Desired result                                                                              |
| --- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| E01 | New hex shape (e.g. radius-based hexagon) using existing topology    | External data/generator, no core edit                                                       |
| E02 | Rectangular footprint of hex cells                                   | Same membership/topology contract; no core branch for shape                                 |
| E03 | Irregular shape / holes / sparse membership, if required             | Exact membership; no rectangular assumption                                                 |
| E04 | New template-based generator                                         | No Board dependency on generator type                                                       |
| E05 | New seeded procedural generator                                      | Seed/algorithm external; valid generated structures accepted                                |
| E06 | Invalid generator output, duplicate or invalid coordinates           | Rejected or normalized according to explicit intrinsic contract                             |
| E07 | Increase board size and grow in a new direction                      | Supported growth preserves structure, indexes and identity policy                           |
| E08 | Batch structural edit with one invalid coordinate                    | No half-applied mutation; explicit failure policy                                           |
| E09 | Expand across origin/negative coordinates                            | No collisions or silent shifting unless specified                                           |
| E10 | Shrink/merge or holes introduced by edit                             | Only if required; explicit structural semantics; no token handling in Board                 |
| E11 | Replace internal Array/Map/index representation                      | Consumers need not change public semantics; do not require actual refactor                  |
| E12 | Add a new token type or change token schema                          | Zero Board core changes and zero Board dependency on token concepts                         |
| E13 | Remove all token/gameplay modules from Board test dependency closure | Board still constructible and spatial queries work                                          |
| E14 | Rehydrate generated or expanded board                                | If supported, invariants and identity preserved                                             |
| E15 | Much larger valid board                                              | Complexity and measured/estimated costs documented; no speculative thresholds               |
| E16 | Different topology beyond hex                                        | Only assess if actual requirement; new topology may legitimately require contract evolution |

Zero Board-core changes is the desired result for extensions within the approved existing abstraction. If an extension changes intrinsic invariants or introduces genuinely different topology, a core contract evolution may be appropriate; report, don't conceal it. No arbitrary extensibility score.

## 8. Required Board-only verification matrix

Discover existing tests; execute safe applicable ones, record actual commands and results. Propose missing tests without creating them. Use existing tooling; no package installation. Where property-based tools exist, use seeded generation and an independent simple membership/neighbor oracle; otherwise propose equivalent randomized or enumerated tests. Do not rely solely on tests that duplicate production implementation.

- Identity stability, distinct boards with identical shape if entity identity required, equality semantics.
- Valid minimal board with no gameplay objects, each supported shape, missing positions, holes, bounds, empty structure policy.
- Coordinate validity (nonfinite, fractions, negatives, boundary/overflow, conversion round trips as applicable), canonical equality and duplicate keys.
- Neighbor relation, symmetry if undirected, boundary corners, disconnected components if supported, geometric distance properties if exposed.
- Mutate original input array/map/cell after creation and returned nested data after reading: canonical state remains protected. Check shared references between boards.
- Valid structural edits; invalid edit; duplicate edit; batch with late failure; sequential vs batch equivalence only if contract promises; stable IDs; recomputed bounds/indexes; old snapshots unaffected if immutable.
- Generator output accepted by normal construction path, malformed input rejected, seeded reproducibility of generator boundary if supported (not an audit of generation quality).
- Rehydration structural round trip and malformed intrinsic state, if mapping exists.
- Query purity and deterministic equivalent results; stable iteration ordering only when promised.
- Headless dependency closure; type-only/transitive gameplay import detection; negative architecture regression examples; no token fixtures needed.
- Performance baseline for realistic and stress sizes; distinguish measured from estimated and record environment.

## 9. Hard gates and final verdict

| Gate                    | Mandatory acceptance                                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1 Dependency boundary  | No confirmed token/gameplay semantic coupling or ownership in Board or its intrinsic dependency closure; evidence includes runtime and type-level paths |
| G2 Structural integrity | Identity, membership, topology, coordinate and supported shape invariants enforced on all relevant paths                                                |
| G3 Encapsulation        | Canonical structure protected from external mutation; supported edits controlled and atomic                                                             |
| G4 Extensibility        | Required new shapes/generators/growth scenarios demonstrated with stable core or justified intrinsic contract evolution explicitly approved             |
| G5 Contract stability   | Clear public semantics and ownership, no representation leaks or speculative mandatory abstractions                                                     |
| G6 Verification         | Sufficient direct evidence, headless tests and regression strategy for critical invariants and dependency boundary                                      |

Gate verdicts: PASS, FAIL, NOT VERIFIED, or DESIGN DECISION REQUIRED. A FAIL cannot be compensated by other gates. An unresolved mandatory gate cannot produce an unconditional pass. Conditional nonrequired capabilities are explicitly N/A at check level; do not fail Board for lacking unapproved features.

Overall verdict: FOUNDATION READY only if all mandatory gates PASS; FOUNDATION NOT READY if any mandatory gate FAIL; FOUNDATION NOT VERIFIED if evidence incomplete and no known mandatory FAIL; DESIGN DECISION REQUIRED when an unresolved contract blocks judgment (list any known FAILs separately; a known fail takes precedence). Report gate coverage and uncertainty, not a misleading aggregate percentage.

## 10. Required report structure

1. Executive verdict, commit/branch, scope and evidence limitations; each gate result and highest risks.
2. AS-IS Board diagram and contract; complete member inventory with intrinsic justification (or lack thereof), dependency graph with edge types and paths, canonical vs derived state, construction/mutation paths.
3. **Board-to-Token dependency report:** every relevant relation (direct, indirect, type-only, semantic), source/target, direction, ownership, justification, SOLID/DDD analysis, verdict, severity, minimum Board-side recommendation. Explicitly say if none found and how absence was checked. Distinguish consumer -> Board from Board -> gameplay. Record unresolved links.
4. A01–A30 checklist and I01–I18 matrix, file:line evidence and test refs; N/A and NOT VERIFIED reasons.
5. E01–E16 stress test matrix: support status, actual extension path, changes needed in core/external/consumer, proof and verdict.
6. Existing tests run, outcomes, missing coverage, architecture fitness gaps and performance evidence.
7. Findings: ID, title, source file:line and minimal excerpt, reproducible evidence, expected contract, actual behavior, violated principle with reasoning, impact, severity, gate status, smallest Board-focused corrective action, regression acceptance criteria. Separate observed defects from hypotheses/design questions. Do not redesign neighbors.
8. Minimal TO-BE Board contract and optional alternatives with tradeoffs only if needed. If current code is good, recommend keeping it. No mandatory new layers/classes or prescribed storage.
9. Incremental remediation roadmap, dependency order, breaking-contract risks, verification gates and owner decisions. No implementation.

Final question: can a new developer add a supported board shape/generator or extend a board without editing fundamental Board behavior, and can a token developer modify token types/rules without touching Board? Answer each separately with evidence, not aspiration.

## 11. Independent investigation procedure

1. Read AGENTS.md, CLAUDE.md, applicable local instructions, approved decisions and the Master Guide. Record branch, SHA, dirty paths, tool versions, packages and scripts. Document conflicts before recommendations. Treat undocumented behavior as observation. Avoid assuming that a Game Master, Placement class or BoardDefinition exists.
2. Locate spatial membership and neighbor computation from actual call sites. Trace creation from a current map through validation to queries. Trace a second different map if present. Identify differences in inputs, branching and reused code. Distinguish the domain model from a UI component named Board.
3. Freeze a list of core paths and symbols BEFORE scoring. Include validators, required base classes, owned cells, topology, coordinate keys, mandatory factories and internal helpers even if named shared. Mark other roles separately as external generation, content, registration, consumers and test tooling. Reconcile moved symbols by responsibility in RECHECK. Moving a switch into a mandatory helper does not remove coupling.
4. Draw two separate diagrams. Show compile-time/runtime dependencies with arrows from user to dependency. Then show authoritative state and write paths. For each member record purpose, input, output, readers, writers, validation, reason to change and whether removing gameplay changes its contract.
5. Trace one hero step between two existing neighbors only up to the Board boundary. Identify the owner of the changing position. Compare Board identity, membership, edges and bounds before/after. An unchanged structure alone cannot prove independence if Board stores occupants. Distinguish a changed wrapper or a rebuilt equal value from changed spatial facts. If the scenario intentionally changes geometry, isolate an ordinary step as the control.
6. Apply sections 4–10 and the probes below. Seek a counterexample to each claimed guarantee. Compare initial and final git status. Report limitations, command exit codes and unexpected effects. Never discard user changes.

## 12. Extended isolation probes

For each E17–E26 record evidence, affected symbols, expected and actual core edits, and verdict. These are dependency probes only. Do not create multiplayer, NPC behavior or a game engine. A missing gameplay capability does not automatically make the dependency question N/A.

| ID  | External change                           | Expected Board result                                         |
| --- | ----------------------------------------- | ------------------------------------------------------------- |
| E17 | Another human participant                 | No player count or controller contract                        |
| E18 | Zero, one and 100 external NPC placements | Same intrinsic board facts and API for fixed geometry         |
| E19 | Add an AI controller                      | No controller imports or hooks                                |
| E20 | Change control of the same hero           | No Board state transition required                            |
| E21 | Change enemy decision logic               | No Board code or type changes                                 |
| E22 | Change turn order                         | No turn or phase semantics                                    |
| E23 | Replace the scenario coordinator          | No required coordinator dependency                            |
| E24 | Change movement policy on fixed edges     | Same structural neighbor answers                              |
| E25 | Omit all participants and pieces          | Board constructs and answers queries                          |
| E26 | Reuse one footprint for two scenarios     | Same normalized spatial results independent of scenario label |

Use two independent proofs for G1. Resolve the real production module and public type closure including path aliases, barrels and dynamic imports. Also run a minimal isolated construction/query probe without gameplay fixtures, globals, mocks or token stubs. If possible deny gameplay imports in an isolated loader and confirm the detector catches a deliberate forbidden import in a disposable control fixture. Never delete or rename actual modules. Inspect generic payloads, occupancy flags, counts and callbacks for semantic coupling. A neutral ID or a consumer holding BoardId alone is insufficient evidence of an error. Classify unresolved edges explicitly. G1 cannot pass from keyword search alone.

## 13. Controlled new-realm experiment

Interpret a new dimension as a new fictional realm on the existing two-dimensional hex topology. A third coordinate axis, stacked layers or new adjacency laws are separate design decisions. This is a technical fixture with no new lore or mechanics. Run the same experiment in BASELINE and RECHECK. Use a disposable external harness and actual public APIs. No private-field access, production edits, bypassed validation, copied Board implementation or artificial token mocks. If registration requires tracked edits, stop at that boundary, list the concrete required changes as estimates, and report integration as unverified. Distinguish a working domain probe from a playable map.

### Frozen fixture Realm-A

Use axial coordinates in the test oracle. Convert through the documented convention for other encodings. Each line contains r followed by the allowed q values.

    r = -1     q = 0, 1
    r =  0     q = -1, 0, 1, 2
    r =  1     q = -1, 0, 1

Expected 9 unique cells. Center (0,0) has six neighbors. Tip (2,0) has two, (1,0) and (1,1). Position (2,-1) lies inside the axial envelope but is absent. Use the independent adjacency oracle max(abs(dq),abs(dr),abs(dq+dr)) == 1 for ordinary axial hexes. Compare exact sorted coordinate sets and undirected edge sets, ignoring iteration order unless promised. Verify all cells, not only the sample points. If the supported contract differs, explain the discrepancy and preserve this fixture as a capability probe. Do not silently replace it with an easier case.

- R1. Feed the footprint through the existing public construction path with no actors. Record the smallest working call sequence. Repeat with reversed input and a distinct board identity if allowed. Compare normalized geometry.
- R2. Produce the same footprint independently from a generator enumerating a radius-one disk and adding (2,0). Reuse normal validation. No new shape enum or realm branch in core. Compare with R1. Report separately whether data-only configuration and external code generation both work.
- R3. If runtime growth is supported, append (2,-1) and (3,-1) as one validated change. Compare all 11 cells and edges with independent reconstruction. Preserve previous coordinates and documented identity semantics. If only construction is supported, test creating the larger map separately and report runtime growth as unsupported or undecided.
- R4. Try an otherwise valid batch ending with a nonfinite coordinate through a legitimate input boundary. Verify rejection with no partial structural changes. Test duplicate handling separately under the declared policy. If no batch API exists, test invalid creation and record the distinction.
- R5. Trace how a realm would be registered and selected through an existing map entry point. Separate domain acceptance, map registration and actual opening of a playable scenario. Only mark each demonstrated step as executed. No token, rendering or game-rule audit.
- R6. Repeat R1 with an external consumer maintaining zero, one and many references to existing cells, then change one reference. Verify invariant geometry. This is a boundary check and does not prove real NPC performance.

### Evidence and cost ledger

For each R1–R6 and each revision record actual API calls, observed result vs oracle, reproduction command or complete harness in report, and evidence class EXECUTED / STATIC / ESTIMATE / BLOCKED. Keep the fixture and oracle fixed. For a changed API show the adapter difference explicitly. Record core files and symbols requiring edits, changed public signatures, existing consumers requiring migration, external generator files, content files, registry touchpoints, test files, duplicated validation and manual steps. Count new and modified files separately. Record nonblank lines added/removed by category if a diff exists. A read-only audit has no production diff by design. Never count that as proof that integration needs zero edits. Unknown cost stays unknown. Report elapsed engineering effort only if actually tracked, separately from test runtime. Do not count audit fixes as the cost of the new map.

Classify the minimum demonstrated extension path for each stage independently.

| Level   | Evidence                                                                                     |
| ------- | -------------------------------------------------------------------------------------------- |
| L0      | New data only through an existing entry point                                                |
| L1      | External generator or registration code, unchanged core and existing consumers               |
| L2      | Existing consumers or multiple unrelated integration points must be modified, core unchanged |
| L3      | Core implementation, invariant or public contract must change for the same topology          |
| Unknown | Evidence insufficient to establish the path                                                  |

Flag L2 for coupling review. L3 fails G4 for required same-contract extensions. A justified new invariant requires owner decision. L0/L1 alone cannot override other failed gates. A required unexecuted realm probe prevents unconditional readiness. Separate the cost of creating a fresh larger map from growing a live board.

## 14. RECHECK and decision page

Read the baseline report and identify both revisions. Without changing branches, inspect the available diff and map every prior finding to FIXED / OPEN / REGRESSED / NOT VERIFIED with fresh evidence. Rerun the same commands and fixtures where possible. Record tool, environment, requirement and harness differences affecting comparison. Re-evaluate all six gates, including unchanged areas. Check that fixes did not hide token state in cells, generic bags, callbacks or wrappers. If baseline evidence is absent, give a standalone verdict and state that improvement cannot be quantified.

Start the report with a decision table containing each gate, previous status, current status, strongest evidence and blocker. Follow with R1–R6 before/after costs and the four answers below. Include all section 10 evidence in appendices.

1. Can Board exist and remain useful when every piece and controller disappears?
2. Can a developer introduce a realm on existing hex topology without core edits? Show the shortest demonstrated path.
3. How much work remains outside Board to register and open the map? Which costs are measured?
4. Which smallest correction or missing decision would change the verdict?

End BASELINE with prioritized proposed fixes and regression criteria. End RECHECK with residual risks and whether the target is met. Stop after the report.
