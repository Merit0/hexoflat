# Recon R0 — генератор підземель: аудит генератора дошок і коду підземель

Дата: 2026-11-25. Аудит лише на читання: код не змінювався, e2e не запускалися.
Шляхи без префікса наведено від `packages/engine/src/`.

**Гілка:** `dungeons-generator-implementation`, HEAD `2820e4f2`, на момент аудиту дерево чисте, на origin не запушена. `map-generator` (tip `6bd12fc8`) **змерджена** через `f701ac0b` (PR #87) і є в main та HEAD. `map-generator-v1` (граф-генератор) не змерджена. HEAD на 182 коміти попереду origin/main за локальним ref, якому 13 днів.

**Тести:** `cd packages/engine && pnpm exec vitest run src/boards src/content/boards src/registry src/map src/utils` → 44 файли, 358 passed, 0 failed, 0 skipped.

## Таблиця A — фази

| Фаза | Статус          | Доказ і порівняння з журналом §15 `docs/BOARD-GENERATOR-PLAN.md`                                                                                                                                                                 |
| ---- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V0   | done            | `boards/measure-board.ts`, `boards/measure-board.test.ts:10`. Збігається                                                                                                                                                         |
| V1   | partial         | Конвеєр готовий: `boards/pipeline/run-board-pipeline.ts:156`, `boards/pipeline/registry.ts:28-71`. Реєстру `WHERE` немає, `TERRAIN` живе окремо без `tableRule`                                                                  |
| V2   | done            | `content/boards/models/cave.ts:4`, `boards/pipeline/pieces/blobs.ts`. Відхилення «радіус 2, а не 3» записане в журналі                                                                                                           |
| V3   | done (лише dev) | `boards/board-model-edit.ts`, `apps/web/src/a-game-scenes/map-scene/components/dev-board-model-tab.vue:102`. UI в браузері не перевірявся                                                                                        |
| V4   | done            | `boards/terrain.ts:19`, `boards/pipeline/pieces/relief.ts:82,107,126`. Журнал каже «усі stepCost 1», у коді поля `stepCost` немає: §4.2 плану (рядок 142) його скасував. `lake`/`ridge`/`sea` не використовує жоден живий рецепт |
| V5   | done            | `content/boards/static/silesia.ts`, `boards/will-budget.test.ts:18`. Збігається                                                                                                                                                  |
| V6   | partial         | `content/boards/atlas.ts:28-30`, `boards/exits.ts:35,58`. `deeper`, `depth` і скидання всіх дощок заходу разом: not found. У журналі це відкладено свідомо                                                                       |
| V7   | reverted        | `BY_REGION` у коді not found. Відкат є в журналі (план, рядок 657), але §13 (рядок 453) досі каже DONE. `regionId` лишився: `map/models/hex-tile-model.ts:34`                                                                    |

Журнал закінчується 2026-11-01. У ньому немає: `squads`, `freeAround`, `dimension`/`foreignPlacements`, рецептів бойового та seeker-поля.

## Таблиця B — REQ-BOARD

| REQ | Тест                                                                                    | Результат                                                                                             |
| --- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 001 | `content/boards/board-library.test.ts:53`                                               | pass                                                                                                  |
| 002 | `boards/pipeline/blobs.test.ts:33`                                                      | pass, неповний: 4 кути рамки перевірені лише для silesia (`boards/build-static-board.test.ts:9`)      |
| 003 | тесту з цим id немає; за змістом `boards/pipeline/world-map-registry-parity.test.ts:25` | missing за назвою; змістовий тест pass                                                                |
| 004 | `content/boards/models/cave.test.ts:14`, `boards/pipeline/rules.test.ts:77`             | pass для генерованої; для статичної під цим id missing                                                |
| 005 | `boards/pipeline/blobs.test.ts:33`                                                      | pass, неповний: перевіряє суму ≥ 4×19, а не кожен регіон і не ширину перешийка                        |
| 006 | `boards/pipeline/rules.test.ts:77,157`, `content/boards/models/cave.test.ts:14`         | pass                                                                                                  |
| 007 | `boards/pipeline/rules.test.ts:116,134`                                                 | pass                                                                                                  |
| 008 | `boards/will-budget.test.ts:18,30`                                                      | pass                                                                                                  |
| 009 | `content/boards/board-library.test.ts:27,33`                                            | pass                                                                                                  |
| 010 | `boards/pipeline/rules.test.ts:173`                                                     | pass                                                                                                  |
| 011 | `boards/pipeline/registry.test.ts:4`                                                    | pass, неповний: схема й `tableRule` так; «тест на кожну деталь», `TERRAIN` і `WHERE` не перевіряються |

## Таблиця C — кроки 4–10

### Крок 4. Реєстри

| Пункт   | Стан                                                                                             | file:line                               |
| ------- | ------------------------------------------------------------------------------------------------ | --------------------------------------- |
| FORM    | drawing, blobs, hexagon, seeker-field; усі з `tableRule`                                         | `boards/pipeline/registry.ts:28`        |
| RELIEF  | drawing, lake, ridge, sea, battle-features; усі з `tableRule`                                    | `boards/pipeline/registry.ts:34`        |
| BOUNDS  | void, wall, seeker-border; усі з `tableRule`; `shore` not found                                  | `boards/pipeline/registry.ts:41`        |
| GATES   | drawing, entry, exits, seeker-camp; усі з `tableRule`; `portal` not found                        | `boards/pipeline/registry.ts:46`        |
| OBJECTS | drawing, rules, battle-cover, squads; усі з `tableRule`                                          | `boards/pipeline/registry.ts:52`        |
| CHECKS  | reachable, shape, required, tactical-budget; усі з `tableRule`                                   | `boards/pipeline/registry.ts:58`        |
| TERRAIN | ground, mountain, water, rubble, ledge, oil, saw; без `tableRule`                                | `boards/terrain.ts:19`                  |
| WHERE   | реєстр not found; закритий Zod-об'єкт region, steps, spacing, freeAround, next; `area` not found | `boards/pipeline/pieces/rules.ts:29-36` |

### Крок 5. CAVE_MODEL

| Пункт     | Стан                                                                                                    | file:line                                                                         |
| --------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Спільне   | UNDERWORLD; `foreignPlacements` chest, rock, stone-wall; version 1; fog FOG; willZone paid; tier [1, 4] | `content/boards/models/cave.ts:5-17`                                              |
| Форма     | рамка 18×17; blobs [4,5], radius 2, branch; wall enclose; entry; без relief                             | `content/boards/models/cave.ts:10,19-21`                                          |
| Об'єкти   | rocks 3–6 (steps 2–12, spacing 1); treasure ×1 (deep, steps 1–17, freeAround 3, required)               | `content/boards/models/cave.ts:26-33`                                             |
| Загони    | bone-court `deep` minSteps 6; skeleton-pack `treasure`; lone-skeleton `dead-end`                        | `content/boards/models/cave.ts:39-41`                                             |
| Перевірки | shape (4 регіони, 19 гексів), reachable, required; 12 спроб + `cave-fallback`                           | `content/boards/models/cave.ts:46-48`, `boards/pipeline/run-board-pipeline.ts:22` |

### Крок 6. Кілька дошок

| Пункт                                 | Стан                                                                                              | file:line                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Атлас                                 | працює: silesia (0,0), silesia-north (0,−1)                                                       | `content/boards/atlas.ts:28`                                                                 |
| Виходи між дошками                    | працює                                                                                            | `world/travel.ts:66`                                                                         |
| `deeper`, рівні `depth`               | not found                                                                                         | —                                                                                            |
| Список локацій                        | закритий: camping, silesia, silesia-north, cave                                                   | `registry/location-key.ts:4`                                                                 |
| Скидання печери при виході            | працює: стара дошка видаляється, нова створюється одразу                                          | `world/world-leave.ts:47,60`, `apps/api/src/world/world.service.ts:399`                      |
| Запечатування зачищеної печери (60 с) | stub: потребує GRAVE на мапі, а перемога ставить `null`; у живому коді GRAVE на мапу не потрапляє | `world/world-leave.ts:56`, `squads/squad-battle.ts:193`, `registry/world-map-registry.ts:94` |
| `clearStoredLocation`, `revealRadius` | not found                                                                                         | —                                                                                            |

### Крок 7. Зв'язки з геймплеєм підземелля

| Пункт                             | Стан                                                                                   | file:line                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 7a Токен загону → бій             | 1 токен → 1 бій; герої навколо токена входять разом                                    | `squads/squad-actions.ts:55`, `squads/squad-battle.ts:81,148`                                |
| 7a ATTACK / SCOUT                 | 2 / 1 Волі, лише з сусіднього гекса                                                    | `content/creatures.content.ts:29,32`                                                         |
| 7a Кілька токенів → один бій      | not found (`engagement` має один `squadId`)                                            | `squads/squad-actions.ts:64`                                                                 |
| 7a Засідка watcher                | працює, але watcher має лише archer-watch, якого в печері немає                        | `squads/apply-squad.ts:80,85`, `hero-movement/apply-move-hero.ts:38`                         |
| 7b Скриня                         | контейнер ролиться при створенні світу; OPEN 2 Волі                                    | `chests/create-chest-containers.ts:10`, `content/constructions.content.ts:227`               |
| 7b Могили                         | лише на бойовій дошці, після перемоги                                                  | `battle/collect.ts:36,66`                                                                    |
| 7b Лут боса                       | гарантовані монети, унікал 5 %, alien roll                                             | `content/loot-tables.content.ts:77-89`                                                       |
| 7c Dimension: розміщення на дошці | працює                                                                                 | `boards/board-dimension.ts:13`, `boards/pipeline/run-board-pipeline.ts:138`                  |
| 7c Dimension: бій                 | працює; біом лише `crypt`                                                              | `battle/battle-dimension.ts:5`, `battle/battlefield.ts:10`                                   |
| 7c Dimension: подорожі            | брами й портальні локації вписані в код                                                | `dimensions/world-connections.ts:3,15`, `world/travel.ts:87,107`                             |
| 7d Витрата Волі                   | єдина функція, подія WILL_SPENT, 8 причин                                              | `knowledge/will.ts:13,33`                                                                    |
| 7d Лічильник витраченої Волі      | лише за ігровий день, без combat-boost і equipment; за захід чи за все життя not found | `game-day/game-day.ts:36,102`                                                                |
| 7e Сувій у печері                 | працює; у бою й таборі відмова                                                         | `portal/portal-rules.ts:56,64,66`                                                            |
| 7e Пара порталів                  | із DUNGEON односторонній, портал назад не ставиться                                    | `portal/portal-rules.ts:93`                                                                  |
| 7e Вихід порталом                 | печера замінюється новою                                                               | `world/portal-world.ts:87`                                                                   |
| 7f Смерть                         | camping, 1 серце, печера нова, портал закрито, інвентар і Воля лишаються               | `world/respawn-world.ts:13,15,32,44`                                                         |
| 7f Покинута поразка               | закривається при вході в гру                                                           | `apps/api/src/world/world.service.ts:691`                                                    |
| 7f Flee                           | not found (LEAVE лише після кінця бою)                                                 | —                                                                                            |
| 7g Туман                          | радіус 1 + бонус спорядження (до +2); атрибут лише на шоломі, який вимкнено            | `map/fog-service.ts:8,47`, `map/hero-fog.ts:5`, `content/equipment-attributes.content.ts:76` |

### Крок 8. Квести

| Пункт                          | Стан                                                                                                                         | file:line                                                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Числовий квест                 | працює як окремий захід `srv-quest`                                                                                          | `quests/seeker-actions.ts:197`, `quests/seeker-commands.ts`                                                 |
| Запуск не на спеціальній дошці | клонує тайли й рельєф будь-якого `ServerWorld` без об'єктів; на живій дошці не працює, команди світу відповідають QUEST_OPEN | `quests/cloned-field.ts:38`, `apps/api/src/world/world.service.ts:299`                                      |
| Вхід (мапа скарбів)            | лише якщо `targetMap` = локація світу; усі картки silesia                                                                    | `quests/world-entrances.ts:61`, `quests/seeker-quests.ts:17`                                                |
| Події завершення               | QUEST_RESOLVED; QUEST_COMPLETED / QUEST_FAILED + QUEST_SUMMARY; QUEST_LOST; CHEST_APPEARED; QUEST_READY; QUEST_CLAIMED       | `quests/resolve-seeker-path.ts:17,50-58`, `quests/seeker-actions.ts:180,194`, `quests/quest-log.ts:254,289` |
| Завершення → зміна дошки світу | not found; лише знімається маркер, скриня з'являється на полі квесту                                                         | `quests/world-entrances.ts:78`                                                                              |
| Засідка хибної скрині          | stub, `ambushEnabled: false`                                                                                                 | `quests/seeker-content.ts:17`                                                                               |

### Крок 9. Ігровий день

| Пункт                          | Стан                                                                                  | file:line                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Правило дня                    | UTC-північ / 150 Волі / 5 квестів / 3 печери; відкривається ліниво наступною командою | `game-day/game-day.ts:21,87`, `content/game-day.content.ts:13`                            |
| Хто користується днем          | дошка квестів, ціна її Refresh, викуп унікалів                                        | `quests/quest-board-state.ts:4`, `quests/quest-board.ts:98`, `trade/unique-buyback.ts:49` |
| День ↔ печера, cooldown печери | not found; товар торговця скидається за `progress.trips`, не за днем                  | `trade/plan-refresh.ts:36`                                                                |

### Крок 10. Збереження заходу в печеру

| Пункт                        | Стан                                                                                     | file:line                                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Де лежить                    | документ `srv-world:<mapId>` + `srv-index`; клієнт має лише проєкцію з косметичним сідом | `world/server-world.ts:61,135,160`, `apps/api/src/expedition/expedition-store.ts:52`, `world/client-projection.ts:61` |
| Reload посеред печери чи бою | відновлюється з сервера                                                                  | `apps/api/src/world/world.service.ts:660,743`                                                                         |
| Скільки печер на героя       | одна (індекс за LocationKey)                                                             | `apps/api/src/world/world.service.ts:105`                                                                             |
| Застарілість                 | лише CONTENT_VERSION; `recipe.version` пишеться, але не порівнюється                     | `apps/api/src/world/world-documents.ts:31`, `boards/pipeline/run-board-pipeline.ts:118`                               |

## measureBoard — CAVE_MODEL, 20 сидів (`cave-seed-0..19`)

| Міра                      | min  | median | max  | mean  |
| ------------------------- | ---- | ------ | ---- | ----- |
| Гексів разом              | 137  | 147.5  | 181  | 154.2 |
| Прохідних                 | 72   | 79.5   | 99   | 82.75 |
| Сер. прохідних сусідів    | 4.03 | 4.195  | 4.37 | 4.21  |
| Гексів із ≤ 2 сусідами, % | 2.6  | 6.25   | 15   | 6.92  |
| Вхід → найдальший, кроків | 16   | 19.5   | 21   | 18.95 |
| Вхід → скриня, кроків     | 10   | 15     | 16   | 14.45 |
| Сума Волі всіх дій        | 17   | 19     | 23   | 19.7  |

Спроб 0–3 (сер. 0.55), регіонів 4–5, зв'язків 3–4 (дерево, без петель), нестач 0. Токени загонів рахуються як прохідна підлога. Журнал V0 (стара печера): прохідних 79–87, сусідів 3.87–4.10, ≤ 2 сусідів 12–15 %, найдальший 15–23, Воля 7–9.

## Ризики

- Запечатування печери не спрацьовує в живій грі — `world/world-leave.ts:56`, `squads/squad-battle.ts:193`
- `params` не передаються, тож `tier` печери завжди 1, а правила `when: {tier}` не спрацюють — `world/server-world.ts:167`
- `recipe.version` ніде не порівнюється: зміна моделі не оновлює збережену печеру — `boards/pipeline/run-board-pipeline.ts:118`
- Одна печера на героя: кілька входів поділять стан — `apps/api/src/world/world.service.ts:105`
- Печера створюється в момент виходу, ще до наступного входу — `world/world-leave.ts:60`
- Вихід за дошку й сувій скидають печеру, тому нескінченний перезахід не має жодного обмеження — `world/world-leave.ts:60`, `world/portal-world.ts:87`
- `'cave'` вписано в лічильник дня, а `progress.trips` рахує будь-який DUNGEON — `game-day/game-day.ts:68`, `world/travel.ts:162`
- Чотири однакові `switch` за видом дошки (навмисно, MAPFIX-5) — `world/world-leave.ts:63`, `world/respawn-world.ts:70`, `world/travel.ts:185`, `portal/portal-rules.ts:93`
- Брами й портальні локації зашиті в код, а не в контент — `dimensions/world-connections.ts:3,15`
- REQ-BOARD-008 не враховує Волю за ATTACK і SCOUT — `boards/will-budget.test.ts:18`
- Залишок C1/B27: `DungeonBoardDescriptor` без продакшн-читачів — `boards/board-descriptors.ts:8`
- `boardSeed` і `GENERATION_VERSION` не викликаються в продакшні — `boards/board-seed.ts:10,17`
- Старий `WorldGenerator` живий через API сценаріїв — `map/providers/hex-map-provider.ts:10`, `apps/api/src/game/scenario-state.service.ts:29`
- Несідований `Math.random` у мапі (вибір фону тайла) — `map/models/hex-map-model.ts:174`
- `defaultRandom` на `Math.random`, у рушії викликачів немає — `utils/random.ts:18`
- Генерація поза сервером: dev-панель перебудовує печеру лише локально — `apps/web/src/stores/dev-board-panel-actions.ts:34,47,57`
- Продубльований обхід досяжності — `boards/measure-board.ts:28`, `boards/board-reachability.ts:14`, `boards/pipeline/pieces/rules.ts:97`, `quests/world-entrances.ts:22`
- `visionRange` ніхто не читає, крім десеріалізації — `content/creatures.content.ts:101,122,143`, `map/models/hex-map-model.ts:308`
- `attempts` загону в печері не діє: після поразки мапа нова — `squads/squad-battle.ts:196`, `world/respawn-world.ts:32`
- Біом бою зашито `'crypt'` — `content/creatures.content.ts:57`, `abstraction/hexobject-abstraction.ts:79`
- Деталі без тесту, названого їхнім id: hexagon, seeker-field, seeker-border, seeker-camp, battle-features, battle-cover, void, squads, shape, tactical-budget — `boards/pipeline/registry.ts:28-58`
- План розходиться з кодом: `shore`, `portal`, `area`, B21 `stepCost`, V7 DONE — `docs/BOARD-GENERATOR-PLAN.md:161,173,198,366,453`
- TODO / FIXME у генераторі та світі: not found

## Відкриті питання до Олега

1. Чи має зачищена печера запечатуватися? Зараз це не працює.
2. Чи має печера отримувати `tier`, і звідки він береться?
3. Чи має печера зберігатися при виході, чи лишається «нова щоразу»?
4. Скільки станів печер на героя: одна чи по одній на кожен вхід?
5. Чи потрібен `deeper` (рівні), і чи скидати всі рівні заходу разом?
6. Чи мають кілька сусідніх токенів зливатися в один бій?
7. Чи потрібна втеча (flee) з бою?
8. Чи має портал із печери бути двостороннім?
9. Чи має смерть забирати щось, крім печери та здоров'я?
10. Чи потрібен лічильник витраченої Волі за захід або за все життя?
11. Чи враховувати ATTACK і SCOUT у бюджеті REQ-BOARD-008?
12. Чи має завершений квест змінювати живу дошку світу (двері, прохід, скриня)?
13. Чи має числовий квест запускатися всередині печери?
14. Чи пов'язувати печеру з ігровим днем (cooldown, нова печера раз на день)?
15. Чи оновлювати збережену печеру при зміні `recipe.version`?
16. Чи видаляти `DungeonBoardDescriptor`, `boardSeed`, `HexMapProvider` і `visionRange`?
17. Чи приводити план у відповідність до коду (`shore`, `portal`, `area`, `stepCost`, V7)?
18. Чи додати REQ-BOARD-003 у назву наявного тесту й доповнити 002, 004, 005, 011?
