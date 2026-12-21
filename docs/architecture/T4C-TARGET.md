# Path of Will — цільова модель для BOARD-AUDIT

Правила нижче фіксують рішення Олега. Позначка «ціль» означає контракт, якого ще немає в коді в описаному вигляді. Посилання на код фіксують поточний стан на `2bb8171b`.

## 1. Мапа

- **1.1** Мапа має `id`, `explorable` і `boards` (ціль), а кожна її дошка знає свій `mapId` (ціль, ідентифікатор мапи-власника).
- **1.2** За `explorable: false` (ціль) всі клітини відкриті, а будь-яке збирання ресурсів заблоковано.
- **1.3** За `explorable: true` (ціль) збирання дозволене, а дослідження веде `BoardExplorer` (ціль).

## 2. Дошка

- **2.1** Дошка є незмінним місцем із `id`, `mapId` і `cells` (цільова форма).
- **2.2** Статична дошка, створена Творцем, залишається незмінною протягом гри.
- **2.3** Згенерована дошка стає незмінною після генерації та видаляється під час завершення її `ScenarioRun` (ціль).

## 3. Клітина

- **3.1** Клітина має `coordinates`, `cellType` і `mapConnector` (цільова форма клітини дошки, однойменні поля проєкції в [server-world.ts](../../packages/engine/src/world/server-world.ts#L82)), а конектор з’єднує дошки на краю.
- **3.2** Клітина описує лише геометрію й тип місця, без полів ігрового стану та об’єктів місцевості на кшталт `STONE_WALL`. [build-static-board.ts](../../packages/engine/src/boards/build-static-board.ts#L41)
- **3.3** B-3 перелічує читачів `regionId` і вилучає поле, якщо гра його не використовує. Рішення про збереження поля належить Олегу. [server-world.ts](../../packages/engine/src/world/server-world.ts#L86)

## 4. Розміщення

- **4.1** `Placement` (ціль) окремо від дошки зберігає відображення «дошка → клітина → стек токенів».
- **4.2** Лише `Croupier` (цільовий власник операцій) записує розміщення.
- **4.3** Токени в клітині утворюють стек без фіксованих шарів, а прихованість є станом токена.

## 5. Круп’є

- **5.1** `placeNewToken` є єдиною фабрикою токенів у цільовій моделі. [token-commands.ts](../../packages/engine/src/world/token-commands.ts#L208)
- **5.2** `placeToken` і `restoreToken` у цільовій моделі завершують спробу розміщення одним із результатів `PLACED` або `REFUSED`. [Тип результату](../../packages/engine/src/world/token-commands.ts#L38), [відновлення](../../packages/engine/src/world/token-commands.ts#L160), [розміщення](../../packages/engine/src/world/token-commands.ts#L179)
- **5.3** `enabledTokenKinds` є параметром `GameBoards` із порожнім набором за замовчуванням. [game-boards.ts](../../packages/engine/src/world/game-boards.ts#L30)

## 6. Межі

- **6.1** Межі є токенами ресурсів із нескінченною місткістю.
- **6.2** Збирати ресурси з меж можна лише на досліджуваних мапах.
- **6.3** Кожне збирання зношує інструмент.

## 7. Сценарій

- **7.1** `Scenario` (ціль) визначає сценарій як контент.
- **7.2** `ScenarioRun` (ціль) зберігає стан проходження й володіє дошками, згенерованими для цього проходження.

## 8. Дослідження

- **8.1** `BoardExplorer` (ціль) має один екземпляр на дошку в межах гри, спільний для всіх гравців у кооперативі.
- **8.2** Відкриті клітини статичних дощок залишаються відкритими назавжди.
- **8.3** `reveal(cells, reason)` (ціль) приймає розкриття з будь-якого джерела.
- **8.4** Вигляд закритих клітин задається одним значенням на дошку.
- **8.5** Клітина героя завжди відкрита.

## 9. Герой

- **9.1** Герой є токеном, який розміщує `Croupier` (ціль, H-1).
- **9.2** Веб малює героя як токен (H-2).

## 10. Сервер і веб

- **10.1** Сервер обчислює всі правила гри, а веб надсилає команди й малює серверну проєкцію. [AGENTS.md](../../AGENTS.md#L14)
- **10.2** Веб застосовує відповіді одним чистим редюсером. Поточна точка зведення змін активної дошки — `updateBoardSnapshot`. [board-snapshot.ts](../../apps/web/src/services/world/board-snapshot.ts#L81)
- **10.3** Контракт клітини для вебу — дискриміноване об’єднання `ClientCellView` з відкритою й прихованою формами. [server-world.ts](../../packages/engine/src/world/server-world.ts#L126)
- **10.4** `worldSeed` залишається на сервері. [server-world.ts, клієнтська схема](../../packages/engine/src/world/server-world.ts#L135), [серверна серіалізація](../../packages/engine/src/world/server-world.ts#L163)

## 11. Рух

- **11.1** Сервер обробляє `WORLD_MOVE_TO` і будує найкоротший маршрут по вже відкритих клітинах у фіксованому порядку сусідів. [world.service.ts](../../apps/api/src/world/world.service.ts#L286), [world-walk.ts](../../packages/engine/src/world/world-walk.ts#L53), [pathfinding-service.ts](../../packages/engine/src/hero-movement/pathfinding-service.ts#L17)
- **11.2** Планування й виконання кроку спираються на одне правило `canEnter`: клітина існує, відкрита для кроку, має прохідний рельєф і допускає актора за правилами блокувань і токенів. [board-queries.ts](../../packages/engine/src/boards/board-queries.ts#L66), [пошук сусідів](../../packages/engine/src/boards/board-queries.ts#L110), [move-planner.ts](../../packages/engine/src/hero-movement/move-planner.ts#L8)
- **11.3** Сервер виконує маршрут покроково, повертає щойно відкриті клітини та зупиняється на відмові або засідці. Цільовий конектор запускає перехід у тій самій команді, зокрема коли герой уже стоїть на ньому. [world-walk.ts, початок маршруту](../../packages/engine/src/world/world-walk.ts#L58), [виконання](../../packages/engine/src/world/world-walk.ts#L109), [world.service.ts, перехід](../../apps/api/src/world/world.service.ts#L824)
- **11.4** Кожна відповідь зі станом завантаженої дошки містить `reach` із записами `{ at, via, steps, cost }`: ціль, попередня клітина, кількість кроків і сумарна прогнозована ціна у Волі з урахуванням спорядження. Клітина героя не входить до дерева, а під час відкритого бою дерево порожнє. Ранні відмови без завантаженої дошки мають окрему форму. [server-world.ts, схема дерева](../../packages/engine/src/world/server-world.ts#L89), [схема знімка](../../packages/engine/src/world/server-world.ts#L135), [world-walk.ts, розрахунок](../../packages/engine/src/world/world-walk.ts#L72), [world.service.ts, схеми відповідей](../../apps/api/src/world/world.service.ts#L174)

## 12. Тестовий gate

- **12.1** До BOARD-AUDIT pre-push запускає lint і typecheck для всього репозиторію, потім board-hero gate. [Хук](../../.husky/pre-push#L3), [запуск gate](../../scripts/pre-push-e2e.sh#L75), [перевірка файлів](../../scripts/board-hero-gate.mjs#L41), [перелік тестів](../../scripts/board-hero-gate.json#L1)
- **12.2** Кожна фаза, що вмикає вид токенів у `enabledTokenKinds`, додає його unit та e2e до gate, знімає їхні пропуски з тегом і завершується після проходження цих тестів у gate. [game-boards.ts](../../packages/engine/src/world/game-boards.ts#L30), [журнал TEST-TAGS](DUNGEON-GENERATOR-JOURNAL.md#L100)
- **12.3** Кожен пропуск у цільовому gate має тег `@needs-tokens:<kind>`. [Чинне правило позначення токенних пропусків](../../AGENTS.md#L35)

- **Завершення фаз B/H.** Кожна фаза B/H знімає пропуски своєї групи й забезпечує проходження її тестів на цільовій моделі. Тест, який фіксує поведінку всупереч T4C-TARGET, переписують під цільову модель або видаляють із зазначенням причини. Поведінку коду визначає цільова модель. Фаза завершується, коли в її групі 0 пропусків без тегу. [Правило для фаз](../../AGENTS.md#L36)

### Початковий стан на 21.12.2026

Свіжий pre-push пройшов на `2bb8171b`. Кількість пропусків Vitest за тегами звірено окремими JSON-звітами з тією самою вибіркою на `e45cf2bc`, підсумки збігаються з логом хука. Playwright пораховано за рядками пропусків у цьому ж логу.

| Вибірка       | `drawn` | `squads` | `portal` | Без тегу | Усього пропусків |
| ------------- | ------: | -------: | -------: | -------: | ---------------: |
| Рушій, Vitest |       0 |        0 |        0 |      501 |              501 |
| API, Vitest   |       1 |        0 |        0 |       71 |               72 |
| Веб, Vitest   |       0 |        5 |        0 |        0 |                5 |
| Playwright    |      13 |        3 |        0 |        1 |               17 |
| **Разом**     |  **14** |    **8** |    **0** |  **573** |          **595** |

Інших видів у тегах цього прогону не зафіксовано. Джерела підрахунку — звіти `/tmp/hexoflat-target-doc-{engine,api,web}.json` та лог `/tmp/hexoflat-target-doc-gate-current.log`. Попередні успішні прогони — `/tmp/hexoflat-target-doc-gate.log` і `/tmp/hexoflat-board-hero-hook-final.log`.

### Причини пропусків без тегу

Облік ведеться за окремим виконуваним випадком, зокрема за кожним рядком параметризованого тесту. Із 573 випадків 572 мають явний пропуск тесту або батьківського набору, а один пропущено через прапорець середовища. Історія декларацій пов’язує явні пропуски з BOARD-EMPTY (`0cb0c072`), де дошки перестали автоматично отримувати токени. Саме це масове вимкнення не встановлює залежності кожного тесту від конкретної групи. Для змішаних випадків і тестів без однозначної залежності вказано власника за контрактом, який тест перевіряє. [Правило BOARD-EMPTY](../../AGENTS.md#L180)

| Причина                                                                                                     | Кількість | Запропонована дія                                                                                                                                                     | Власник | Приклади                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------- | --------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Явний пропуск, потрібні намальовані токени                                                                  |        35 | Додати `@needs-tokens:drawn`.                                                                                                                                         | B-2     | [Скриня табору](../../packages/engine/src/content/boards/camp-object-spot.test.ts#L25), [вхід до підземелля](../../packages/engine/src/boards/delve-retreat-budget.test.ts#L5), [брама з креслення](../../apps/api/src/world/transition-fixture.integration.spec.ts#L87)                    |
| Явний пропуск, потрібні загони або бій, який вони запускають                                                |        21 | Додати `@needs-tokens:squads`.                                                                                                                                        | B-2     | [Розміщення бою](../../packages/engine/src/world/battle-placement.test.ts#L206), [прихований спостерігач](../../apps/api/src/world/delve-fog.integration.spec.ts#L191), [маршрут через загони](../../packages/engine/src/world/world-fixtures-route.test.ts#L96)                            |
| Явний пропуск, потрібен портал сувою                                                                        |         7 | Додати `@needs-tokens:portal`.                                                                                                                                        | B-2     | [Відкриття порталу](../../packages/engine/src/world/portal-world.test.ts#L233), [події перенесення](../../packages/engine/src/world/world-token-writes.characterization.test.ts#L74), [серійний ID порталу](../../apps/api/src/world/delve-token-ids.integration.spec.ts#L158)              |
| Явний пропуск, тест вимагає вилученого збереження токенів усередині документа дошки                         |         3 | Видалити тести, які вимагають `board.tokens` або `board.removed` у документі дошки. Ці поля вивела з документа фаза BOARD-EMPTY. Поточну форму перевіряє REQ-SAVE-29. | B-1     | Попередні місця в ревізії `2bb8171b` — `packages/engine/src/world/static-board-document.test.ts:109,171` і `apps/api/src/world/delve-token-ids.integration.spec.ts:295`. [Чинне покриття](../../packages/engine/src/world/board-cells-format.test.ts#L21)                                   |
| Явний пропуск після BOARD-EMPTY, контракт дошки, проходження або збереження                                 |       139 | Зберегти й повернути до виконання у B-1 з поточними дошками та документами.                                                                                           | B-1     | [Власник дошки](../../packages/engine/src/world/open-board.test.ts#L30), [життєвий цикл проходження](../../apps/api/src/world/journey.integration.spec.ts#L485), [зафіксована генерація рівнів](../../packages/engine/src/world/delve-generation-output.characterization.test.ts#L133)      |
| Явний пропуск після BOARD-EMPTY, контракт розміщення, реєстру або дій із токенами зі змішаними залежностями |       229 | Зберегти й повернути до виконання у B-2 з мінімальною розкладкою для кожного контракту.                                                                               | B-2     | [ID розкладки](../../packages/engine/src/world/delve-final-ids.test.ts#L77), [реєстр розміщень](../../packages/engine/src/world/game-boards-loading.test.ts#L169), [команда підняття](../../apps/api/src/world/token-commands.integration.spec.ts#L114)                                     |
| Явний пропуск після BOARD-EMPTY, контракт клітин, рельєфу, проходу або країв                                |        66 | Зберегти й повернути до виконання у B-3 на цільовій геометрії клітин.                                                                                                 | B-3     | [Прохід біля перешкоди](../../packages/engine/src/boards/board-queries.test.ts#L188), [форма печери](../../packages/engine/src/boards/pipeline/blobs.test.ts#L64), [доступність об’єктів](../../packages/engine/src/boards/static-reachability.test.ts#L67)                                 |
| Явний пропуск після BOARD-EMPTY, контракт туману, розкриття або проєкції при дослідженні                    |        41 | Зберегти й повернути до виконання у H-1 через стан дослідження.                                                                                                       | H-1     | [Режим без туману](../../packages/engine/src/world/board-fog-mode.test.ts#L41), [проєкція входу](../../packages/engine/src/world/board-entry-projection.characterization.test.ts#L69), [повторне завантаження після розкриття](../../apps/api/src/world/delve-fog.integration.spec.ts#L167) |
| Явний пропуск після BOARD-EMPTY, контракт токена героя та його присутності                                  |        31 | Зберегти й повернути до виконання у H-1 з токеном героя.                                                                                                              | H-1     | [Перенесення героя](../../packages/engine/src/world/hero-presence.test.ts#L48), [позиція в API](../../apps/api/src/world/hero-token.integration.spec.ts#L253), [присутність після головоломки](../../apps/api/src/world/delve-fog.integration.spec.ts#L254)                                 |
| Умовний пропуск, панель діагностики потребує прапорця середовища                                            |         1 | Середовище. Запускати цей сценарій з `E2E_BOARD_DIAGNOSTICS=1` у перевірці gate перед аудитом.                                                                        | H-2     | [Єдиний пропущений сценарій](../../apps/playwright/e2e/board/board-diagnostics.spec.ts#L8), [підключення збірки панелі](../../apps/playwright/playwright.config.ts#L6)                                                                                                                      |
| **Разом**                                                                                                   |   **573** | **63 тегувати, 506 зберегти, 3 видалити, 1 запустити з потрібним середовищем.**                                                                                       |         |                                                                                                                                                                                                                                                                                             |

У цьому прогоні **0** пропусків спричинили умови недоступності PostgreSQL і **0** мали статус `todo`. Перевірки відмови за вимкненого прапорця всередині самого сценарію є явними пропусками, коли декларація тесту містить `it.skip`. [Перевірка доступності БД](../../apps/api/src/world/delve-fog.integration.spec.ts#L41), [сценарій відмови](../../apps/api/src/world/delve-fog.integration.spec.ts#L230)

| Правило аудиту                                | Як перевірити                                                                                                                                                                                                                          | Власники                                                                                                                 |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Пропусків без тегу в gate — 0 до BOARD-AUDIT. | Запустити `E2E_BOARD_DIAGNOSTICS=1 sh .husky/pre-push` з доступним PostgreSQL. Звірити кожен пропуск із повною назвою в JSON-звітах Vitest для списків gate і звіті Playwright. У кожної групи вище має лишитися 0 пропусків без тегу. | B-1 — дошки й вилучене збереження, B-2 — розміщення й теги, B-3 — клітини, H-1 — герой і дослідження, H-2 — діагностика. |

## 13. Відкриті борги

| Борг                             | Умова закриття                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WB-1c, підказки світових токенів | За повернення намальованих токенів усунути раннє відсікання для дошок поза квестом і перевірити картку скрині сховку та входу до підземелля перед зняттям пропусків. [hex-info-tooltip.vue](../../apps/web/src/components/gui/hex-info/hex-info-tooltip.vue#L33), [журнал](DUNGEON-GENERATOR-JOURNAL.md#L9)                                                                                                                                                                                                                                                                                                                             |
| WB-1h, пошук входу до підземелля | Читати входи з креслення і для явно заданого, і для автоматичного маршруту до табору. Нині пошук входу на зібраній дошці читає `tokenOn`, а складання для розрахунку використовує порожній набір токенів. [Пошук](../../packages/engine/src/delves/delve-retreat-budget.ts#L40), [складання для явного маршруту](../../packages/engine/src/delves/delve-retreat-budget.ts#L67), [журнал](DUNGEON-GENERATOR-JOURNAL.md#L105)                                                                                                                                                                                                             |
| WB-1g, ціль порталу              | Веб надсилає лише намір використати сувій, сервер вибирає гекс через `findPortalSpot`. Нині веб підставляє першого сусіда, серверна команда відкриття приймає цю ціль, а серверний пошук уже використовується для розміщення порталу призначення під час переходу. [equip-token.vue](../../apps/web/src/a-game-scenes/inventory-scene/components/equip-token.vue#L174), [Відкриття](../../packages/engine/src/world/portal-world.ts#L39), [Перехід](../../packages/engine/src/world/portal-world.ts#L108), [portal-placement.ts](../../packages/engine/src/portal/portal-placement.ts#L32), [журнал](DUNGEON-GENERATOR-JOURNAL.md#L108) |
| D6b-2, анімація спуску           | Повернути появу спуску як візуальний ефект клітин `revealed` із серверної відповіді з групою токенів входу. Історична реалізація `queueDescentReveal` — `2825e55a:apps/web/src/services/world/board-reveals.ts:11`. [Поточне застосування розкритих клітин](../../apps/web/src/services/world/board-snapshot.ts#L84), [журнал](DUNGEON-GENERATOR-JOURNAL.md#L102)                                                                                                                                                                                                                                                                       |
| TOOL-RING, кільце інструментів   | Із групою токенів інструментів відновити шаблон, стилі й анімацію кільця та брати його дані із серверної проєкції. Історичний шаблон — `d9cd87d1:apps/web/src/a-game-scenes/map-scene/components/tool-hex-tile.vue:1`. [Журнал](DUNGEON-GENERATOR-JOURNAL.md#L123)                                                                                                                                                                                                                                                                                                                                                                      |

## 14. Контрольний список аудиту

Команди пошуку виконуються з кореня репозиторію. Для цільових правил збіг показує місця, які треба звірити з правилом. Чинний тест, що перевіряє частину правила, є відправною точкою. Власники майбутніх перевірок нижче є розподілом для аудиту TARGET-DOC.

| Правило                                   | Як перевірити                                                                                                                                                                                  | Фаза |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 1.1 Мапа й належність дошки               | `rg -n 'explorable\|mapId\|boards:' packages/engine/src/boards packages/engine/src/world` — звірити двосторонню належність у типах і при відкритті                                             | B-1  |
| 1.2 Мапа без дослідження                  | `rg -n 'explorable' packages/engine/src` — простежити початкове відкриття всіх клітин і відмову кожного шляху збирання                                                                         | B-1  |
| 1.3 Досліджувана мапа                     | `rg -n 'explorable\|BoardExplorer' packages/engine/src` — простежити дозвіл збирання й передачу розкриття досліднику дошки                                                                     | B-4  |
| 2.1 Незмінна форма дошки                  | `rg -n 'readonly (id\|mapId\|cells)\b' packages/engine/src` — звірити форму й незмінність вкладених клітин                                                                                     | B-1  |
| 2.2 Статична дошка                        | `rg -n 'buildStaticBoard\|static-board-cells' packages/engine/src apps/api/src` — звірити, що гра не переписує креслення чи геометрію зібраної дошки                                           | B-1  |
| 2.3 Життєвий цикл згенерованої дошки      | `rg -n 'ScenarioRun\|closedVisitBoards' packages/engine/src apps/api/src` — простежити створення, відсутність змін клітин після генерації й видалення під час завершення                       | B-1  |
| 3.1 Клітина й крайовий конектор           | REQ-BOARD-013, плюс `rg -n 'mapConnector\|cellType' packages/engine/src` для звірки форми клітини й крайового обмеження                                                                        | B-3  |
| 3.2 Клітина без ігрового стану й об’єктів | `rg -n 'STONE_WALL\|isRevealed\|tokenId\|movementBlocked' packages/engine/src/boards packages/engine/src/map` — звірити всі поля типу клітини й складання місцевості                           | B-3  |
| 3.3 Читачі регіону                        | `rg -n '\bregionId\b' packages/engine/src apps/{api,web}/src` — перелічити читачів і звірити результат із рішенням Олега                                                                       | B-3  |
| 4.1 Окремий стек розміщення               | `rg -n 'Placement\|TokenRegistry\|TokenLayer' packages/engine/src/{world,map}` — звірити шлях дошка → клітина → стек і відсутність розміщення в даних дошки                                    | B-2  |
| 4.2 Один власник записів                  | `rg -n 'Croupier\|onlyCroupier\|registry\.(put\|take)' packages/engine/src apps/api/src` — перевірити всі точки запису                                                                         | B-2  |
| 4.3 Стек і прихованість                   | `rg -n "'TOP'\|'COVERED'\|'ACTOR'\|conceal" packages/engine/src/{world,map}` — звірити відсутність фіксованих шарів і місце збереження прихованості                                            | B-2  |
| 5.1 Єдина фабрика                         | `rg -n 'placeNewToken\|HexObjectFactory\.create' packages/engine/src apps/api/src -g '!*.test.ts' -g '!*.spec.ts'` — перевірити входи створення токенів                                        | B-2  |
| 5.2 Результати розміщення                 | `rg -n 'placeToken\|restoreToken\|PLACED\|REFUSED' packages/engine/src/world/token-commands.ts` — перевірити тип і всі гілки результату обох операцій                                          | B-2  |
| 5.3 Порожній набір видів за замовчуванням | `rg -n 'constructor.*enabledTokenKinds' packages/engine/src/world/game-boards.ts`                                                                                                              | done |
| 6.1 Нескінченні ресурси меж               | `rg -ni 'border\|infinite\|capacity' packages/engine/src/content packages/engine/src/world` — простежити тип межі й правило, за яким запас не вичерпується                                     | B-3  |
| 6.2 Дозвіл збирати з меж                  | `rg -ni 'explorable\|gather\|harvest' packages/engine/src/world packages/engine/src/tokens` — звірити перевірку мапи у всіх діях збирання з меж                                                | B-3  |
| 6.3 Знос при кожному збиранні             | REQ-TOOL-WEAR-05; `rg -n 'TOOL_WORN' packages/engine/src apps/api/src` — перевірити кожну гілку збирання з меж за [подією зносу](../../packages/engine/src/inventory/apply-inventory.ts#L185)  | B-3  |
| 7.1 Контент сценарію                      | `rg -n '\bScenario\b' packages/engine/src/content packages/engine/src` — звірити, що опис входить до контенту                                                                                  | B-1  |
| 7.2 Стан і власність проходження          | `rg -n 'ScenarioRun\|closedVisitBoards' packages/engine/src apps/api/src` — звірити власника згенерованих дощок і його збереження                                                              | B-1  |
| 8.1 Спільний дослідник                    | `rg -n 'BoardExplorer' packages/engine/src apps/api/src` — простежити створення та ключ гри й дошки без ключа гравця                                                                           | B-4  |
| 8.2 Постійне розкриття                    | `rg -n 'BoardExplorer\|isRevealed\|reveal' packages/engine/src/world/static-board* packages/engine/src/world` — простежити монотонність при записі, виході й повторному відкритті              | B-4  |
| 8.3 Розкриття з різних джерел             | `rg -n 'BoardExplorer\|\.reveal\(\|FOG_REVEALED' packages/engine/src` — простежити виклики зі всіх джерел і передачу причини                                                                   | B-4  |
| 8.4 Один вигляд закритих клітин           | REQ-GEN-FOG-08 у `tiles-layer.sparse-map.characterization.test.ts`; `rg -n 'BoardExplorer\|fogLook' packages/engine/src apps/web/src` для звірки джерела вигляду                               | B-4  |
| 8.5 Відкрита клітина героя                | REQ-MOVE-38; `rg -n 'revealHeroSight\|BoardExplorer' packages/engine/src/{world,map}` — простежити відкриття під час появи й переміщення                                                       | H-1  |
| 9.1 Розміщення героя круп’є               | REQ-HERO-01 і REQ-HERO-05 у `hero-presence.test.ts` — звірити майбутнє розміщення й перенесення одного токена                                                                                  | H-1  |
| 9.2 Малювання героя як токена             | `rg -n 'hero-layer\|heroCoordinates' apps/web/src/render` — простежити джерело й шлях малювання героя; перевірити `hero-layer.test.ts`                                                         | H-2  |
| 10.1 Правила на сервері                   | `rg -n 'walkOnServer\|WORLD_MOVE_TO\|updateBoardSnapshot' apps/web/src apps/api/src/world` — простежити шлях команди, проєкції та малювання; перевірити межу на інших діях, відновлених у фазі | H-2  |
| 10.2 Єдиний чистий редюсер                | `rg -n 'updateBoardSnapshot\|result\.revealed' apps/web/src` — перевірити всі шляхи застосування відповіді та відсутність мутацій аргументів редюсера                                          | H-2  |
| 10.3 Об’єднання клієнтських форм          | REQ-WB-0A і REQ-WB-0A-FIX у `client-projection.test.ts`                                                                                                                                        | done |
| 10.4 Сід залишається на сервері           | REQ-SEED-1 у `client-projection.test.ts`                                                                                                                                                       | done |
| 11.1 Найкоротший відкритий маршрут        | REQ-MOVE-01, REQ-MOVE-02, REQ-MOVE-05 і REQ-MOVE-06 у `world-walk.test.ts`                                                                                                                     | done |
| 11.2 Спільне правило проходу              | REQ-MOVE-28 і REQ-MOVE-29; `rg -n 'canEnter\|HERO_STEP' packages/engine/src/hero-movement packages/engine/src/boards/board-queries.ts`                                                         | done |
| 11.3 Виконання кроків і перехід           | REQ-MOVE-07, REQ-MOVE-08, REQ-MOVE-14, REQ-MOVE-24 і REQ-BOARD-013; гілка засідки — REQ-MOVE-11                                                                                                | done |
| 11.4 Дерево досяжності у відповідях       | REQ-MOVE-27, REQ-MOVE-30, REQ-MOVE-36, REQ-MOVE-37, REQ-MOVE-45 та REQ-MOVE-51–53                                                                                                              | done |
| 12.1 Перевірки pre-push                   | `sh .husky/pre-push` — звірити lint, typecheck, unit та e2e з конфігурацією                                                                                                                    | done |
| 12.2 Розширення з кожною групою           | `git --no-optional-locks diff HEAD -- scripts/board-hero-gate.json packages/engine/src apps/api/src apps/web/src apps/playwright/e2e` — звірити змінені дозволи, списки gate й теги фази       | B-2  |
| 12.3 Тег на кожному пропуску              | `sh .husky/pre-push` — для вибірки gate звірити кожен пропуск зі звітом за окремими тестами й вимагати тег також для умовних пропусків                                                         | B-2  |
