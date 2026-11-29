# Генератор підземель: журнал прогресу

План: [DUNGEON-GENERATOR-PLAN.md](./DUNGEON-GENERATOR-PLAN.md) (формат рядка — §7.7). Новий рядок додавати зверху. Рядок таблиці й рядок деталей — до 400 символів. Повні старі записи: `git --no-optional-locks show 1a6185dd:docs/architecture/DUNGEON-GENERATOR-JOURNAL.md`.

<!-- prettier-ignore-start -->

| Дата | Фаза | Результат | Відхилення | Борги |
| --- | --- | --- | --- | --- |
| 29.11.2026 | A2, аудит | Відкриття фіксує рецепти, параметри, конвеєр і квест входу. Старий запис фіксує конфігурацію при першій побудові нового рівня. | Версія прогресу та CONTENT_VERSION збережені. | — |
| 29.11.2026 | A1, аудит | Каталог, конвеєр і dev-редактор перевіряють рецепти спільно. Профіль перевіряє ролі входу, печери й боса на контрольній побудові. | — | — |
| 27.11.2026 | A0, аудит | E2E перезавантаження спершу шукає крок поза зонами вартових і перевіряє нову позицію. | Якщо всі сусідні прохідні гекси під наглядом, тест завершує бій до перезавантаження. | Сценарій боса не знайшов маршрут у першому прогоні, окремий повтор пройшов. |
| 27.11.2026 | D9a, калібрування | Застосовано пороги Волі 110 / 55–115, 130 / 75–150, 160 / 100–180. REQ-DELVE-018 перевіряє 500 сидів кожного профілю. | — | E2E перезавантаження: крок перед перезавантаженням може запустити бій. |
| 27.11.2026 | D9b | Вкладка «Походи» показує статистику для активного або вибраного входу на 100 чи 500 сідах. | Симуляція у вебворкері, який завантажує лише dev-збірка. | REQ-018 чекає погодження порогів. |
| 27.11.2026 | D9a | `simulateDelves(profileId, { seeds })`, CLI `simulate:delves`. REQ-019: 100% на 500 сидів для кожного входу. | Два API-тести явно готують скриню й ключ. Пропозиція: 110 / 55–115, 130 / 75–150, 160 / 100–180. | REQ-018 чекає погодження. |
| 27.11.2026 | D8 | `cave-boss` v3 ховає портал до перемоги. Після перемоги портал, вихід і сувій закривають похід із `BOSS`. | Старий рівень v2 ховає портал, якщо бос живий. | Окремий спрайт порталу. |
| 27.11.2026 | D7 | `delve-cave` v1 додає шанс скрині й охорони. `delve-key` відкриває спуск цього рівня і зникає після закриття походу. | API вилучає ключі після втрати рівня. | Спрайт ключа (зараз сувій). |
| 27.11.2026 | D6b-2 | Шукач повертається на той самий рівень і гекс. Спуск плавно з’являється, усі 4 сценарії `delve.spec.ts` пройшли в Chromium. | E2E поповнює Волю після квесту та йде до воріт звичайними командами через хук, зберігаючи ручну дію на воротах. | — |
| 27.11.2026 | D6b-1 | `delve-entry` v3 підбирає квест Шукача за сідом. Успіх повертає героя на той самий гекс і відкриває спуск, невдача лишає жетон для нової платної спроби. | Маркер v2 додається при завантаженні. Відповідь квесту містить проєкцію `world`. | D6b-2: підключити проєкцію, анімацію й E2E. |
| 26.11.2026 | D6a | П’ять ефектів, внутрішній `APPLY_EFFECTS`. У `delve-entry` v2 спуск зберігається за стіною й потрапляє в проєкцію після відкриття. | Ціль — координати. `start-battle` створює engagement. API-заготовка відкриває спуск для тестів рівня 2. | D6b-1 підключить квест, D6b-2 оновить браузерний сценарій. |
| 26.11.2026 | D5b | Відкриті загони в поході підсвічують зони за `creature.visionRange`. Шар оновлюється за `dirtyTick` після відкриття чи зняття жетона, перекриття малюється один раз. | На поверхні збережено підсвічування лучників. | Олегу перевірити відтінок у печері. |
| 26.11.2026 | D5a | Один бій для всіх зон на гексі, включно з кроком зусиллям. Радіус 2 для `lone-skeleton`, `skeleton-pack`, `archer-watch`, `bone-court`; нові `cave` v3 та `cave-boss` v2 мають безпечні переходи. | `squadId` збережено для сумісності; рушій читає `squadIds[]`. | D5b: показ зон за `SquadView.zoneRadius`. |
| 26.11.2026 | D4 | Сувій поза боєм лишає похід `OPEN` і повертає на той самий рівень і гекс. Підтверджена втеча закриває похід, видаляє рівні й лишає серця героя. | `WORLD_PORTAL_FLEE` звіряє карту, бій і день; підтвердження в діалозі браузера. | — |
| 26.11.2026 | D3b | Веб показує номер рівня; спуск і підйом через руку. Chromium: reload зберігає рівень 2 і гекс, безкоштовний відступ повертає вхід у `FREE`. | Ціль переходу береться з відповіді сервера; E2E бере маршрут із застосунку. | Сценарій рівнів тривав 117 с із ліміту 120 с. |
| 25.11.2026 | D3a | Рівні походу в рушії й API: `entry` → 0..N `cave` → `boss`, `descent`, безкоштовний відступ. Рецепти `delve-entry` v1, `cave-boss` v1, `cave` v2. | `bone-court` знято з `cave` (§3.1: «без боса»); `i18n` 2 об'єктів і 1 веб-знімок — у web | спрайти `delve-descent`, `delve-exit-portal`; деталі нижче |
| 25.11.2026 | H2 | Скіли: `SKILL.md` ≤ 11 КБ, деталі в `references/`; `docs/STANDING-RULES.md`; перевірка втрат 0. | `TODO(D6)` у D3a/D6a замінено на журнал + тест (Олег); 19 рядків скілів узгоджено з `AGENTS.md` | — |
| 25.11.2026 | H1 | План rev. 2 злито; правила в `AGENTS.md`, `CLAUDE.md` = імпорт; `.agents/skills` — симлінк. | §0 і §4 лишилися з репозиторію; пари prettier-ignore в плані й журналі; промпти виконаних фаз — лише в git | закрито в H2 |
| 25.11.2026 | D2c-2 | Крок зусиллям у вебі: панель на мапі, «Потрібна Воля», передперегляд досяжного гекса. | Smart Step e2e: 5 кроків замість 20, тест поділено на 2 (прийняв Олег) | API-фікстура `paidSteps` + гекс героя |
| 25.11.2026 | D2c-1 | Крок зусиллям у рушії та API; `generateHallQuestion` чистий, Зал не змінено. | версія схеми `progress` 15 не змінена (`effort` необовʼязкове) | 4 відкриті пункти в деталях |
| 25.11.2026 | D2b | Похід працює на сервері й у вебі для кожного входу; виснаження видалено. REQ-DELVE-003, 004, 008, 020 зелені, e2e 4/4. | `sealedUntil` лишається в кроці 14 → 15; таблицю маршрутів винесено | SQL `0009` вручну; фікстурний вхід без проєкції |
| 25.11.2026 | D2b, рішення Олега | Нуль Волі ніколи не поразка (R23). Для входу досить ціни входу (R24). | R23 скасовує W6 і виняток гексу прибуття D2a | — |
| 25.11.2026 | D2a, рішення Олега | Прийнято `mapId` = UUID, сід із секретом, `DELVE_REJECTED`. | виняток виснаження на гексі прибуття (скасовано R23) | пороги 80/150/250 виправив D2b |
| 25.11.2026 | D2a | `DelveRecord` на вхід; день = 500 Волі; місткість ≤ 500. REQ-DELVE-003 (engine), 004, 005, 006 (500 сидів), 017, 020 зелені. | `mapId` = UUID замість `delve:<entranceId>:<index>` | 7 адаптерів — закрив D2b |
| 25.11.2026 | D1, рішення Олега | D2b мігрує `silesia` під час читання; `seeker-1..3` правильні; редактор дошок не зберігає невалідне креслення. | `seq-path-01` був лише прикладом | D6b: квест на клоні рівня `entry` |
| 25.11.2026 | D1 | Три профілі входів, лінтер, `tier` входу доходить до печери. REQ-DELVE-001, 002 зелені. | `entryQuests` = `seeker-1..3`; печера від `tier` не залежить | обмеження 1–4 закрив D2 |
| 25.11.2026 | Рішення після D0 | R19–R22: Воля — міра складності, стеля 500, телепорт як є. День = 500 Волі (Q1). | REQ-BOARD-008 перевизначає D3; бюджету рівня ≤ 40 немає | — |
| 25.11.2026 | План | Додано R19–R22, REQ-DELVE-018…020, REQ-BOARD-008, пороги, Q1, W2–W6. | промпти D2a, D3, D9 узгоджено | — |
| 25.11.2026 | D0, рішення Олега | REQ-BOARD-004: дерево досяжне рубанням, `barrier` не рахуємо. REQ-BOARD-005: 19 гексів — до обʼєктів. | «шлях до `descent` ≤ 40» замінило REQ-BOARD-008 | `initialTileImage` — рядок, не чіпаємо |
| 25.11.2026 | D0 | REQ-BOARD-001…011 мають тести; 10 деталей і `TERRAIN` покрито. Дошки байт у байт ті самі. | `loop` виправлено; гори в кутах `silesia-north` дозволено | `generateTiles` / `initialTileImage` |
| 25.11.2026 | R0 | Розвідка: V0–V6 робочі, V7 відкочено; 358 тестів зелених; печера 72–99 прохідних, 4.2 сусіди. | — | — |

<!-- prettier-ignore-end -->

## Деталі

Порядок той самий: новіші зверху.

- **D3a, спрайти для Олега:** ключі об'єктів `delve-descent`, `delve-exit-portal`; заглушки — `cave-entrance-token-image.png` і `hero-portal/portal-runes-frame.png`. Очікувані файли: `hex-constructs/delve-descent-token-image.png`, `delve-exit-portal-token-image.png`.
- **D3a, D6/D8:** `descent` рівня входу видимий до D6; тест «entry-level descent is visible until D6 hides it» (`delve-level-models.test.ts`) змінює D6a. `delve-exit-portal` видимий, без дій; вмикає D8.
- **D3a, команди й події:** `DESCEND_DELVE`, `ASCEND_DELVE`; `DELVE_LEVEL_BUILT`, `DELVE_LEVEL_ENTERED`; відмови `NO_SUCH_LEVEL`, `NOT_IN_DELVE`. Втрачений сусідній рівень → `LEVEL_LOST`, герой біля входу. Зміна рівня — не похід (`trips`).
- **D3a, REQ-BOARD-008:** найгірший відрізок на 500 сидах: entry 25, cave 29, boss 32 (межі 80/150/250); дані не змінено. Рядок 008 у `BOARD-GENERATOR-PLAN.md` описує старе правило.
- **D3a, для D3b:** проєкція `delveEntrances` має `level { number, total }` і `inside`, без `mapId`; `touched` не містить рівня тієї самої локації. Фікстура `cave` ставить героя на рівень `entry` (без скрині й загонів). E2E у D3a не запускали.
- **D3a, tier боса:** `tier + 1` (до 4) лише для бою з `profile.boss.squad`: `params.bossTier` → `fightDropContext`. `progress` v15 і `CONTENT_VERSION` не змінено: `levels[].mapId`, `recipeVersion` необов'язкові.
- **D2c-2, вхід:** `use-tile-click.ts` питає `needsEffortStep` (Воля 0, платна зона, сусідній гекс, крок не безкоштовний); `composables/use-effort-step.ts`, `effort-step-panel.vue`, `services/effort/effort-projection.ts`.
- **D2c-2, панель:** той самий гекс — той самий приклад, інший — новий. Закривають Скасувати, Escape, рука, крок, мапа, бій, Воля > 0; після reload закрита. «Не так. Спробуй ще» — загальний банер.
- **D2c-2, спільне:** `walkOnServer(WalkCommand)`, `landStep`/`logWalk` (`services/hero-movement/land-step.ts`), одна `mathExpression`.
- **D2c-2, тексти:** 0 Волі → «Потрібна Воля» (`useWillPricing.shortageText`), > 0 → «Недостатньо Волі»; довгий маршрут — `services/hero-movement/will-shortage.ts`, без шляху — «Надто далеко».
- **D2c-2, передперегляд:** `effort` у `use-move-preview.ts`; штриховий контур `movePreviewStyle`/`dashedHexOutline` у `render/layers/move-preview-style.ts`.
- **D2c-2, тести:** `effort-step-panel` 12, `e2e/board/effort-step` 2, `effort-move-preview` 11, `move-preview-style` 3; входи в печеру (`will-economy`, `return-portal`, `dimensions`, `slow/dungeon-exit`) 14/14 без правок.
- **D2c-2, тест `will-economy`:** тепер «A click alone never moves a hero without Will in Silesia»; `equipment-smart-step.integration` перевіряє `effort`.
- **D2c-2, `slow/hero/equipment-smart-step`:** таймаут 120 с не піднято; 2 воркери, 2 запуски, 4/4 і 4/4; найдовший 1.6 хв, `serial` не потрібен; цикл на 20 кроків — у рушії та API.
- **D2c-2, борг:** API test fixture to set `paidSteps` and hero hex - would cut slow/hero/equipment-smart-step to seconds.
- **D2c-1, стан:** `progress.effort { issued, recent (8), open }`; сід = sha256 від `worldSeed` і героя. Проєкція: `effortChallenge { challengeId, target, question }`, лише поки Воля 0 і той самий гекс. Складність — `knowledge.history` (лише читає).
- **D2c-1, команди:** `REQUEST_EFFORT_STEP`, `ANSWER_EFFORT_STEP` (потрібен `expectedMapId`); події `EFFORT_CHALLENGE_ISSUED`, `EFFORT_ANSWER_WRONG`, `HERO_MOVED`, `EFFORT_STEP_REJECTED`.
- **D2c-1, відмови:** `WILL_NOT_EMPTY`, `IN_CAMPING`, `INVALID_STEP`, `BLOCKED`, `EFFORT_CHALLENGE_NOT_FOUND`, `BATTLE_OPEN`, `NO_POSITION`.
- **D2c-1, рух:** спільні `moveOneHex`/`arriveAt` зі `stepWorld`; додає `steps`, не додає `paidSteps` і `willSpent`. Тести: `world/effort-world.test.ts`, `effort/*.test.ts`, API `world/effort.integration.spec.ts`.
- **D2c-1, відкрите:** (1) безкоштовний N-й крок Smart Step при 0 Волі — звичайний `WORLD_STEP`; (2) приклад не міняє історію Залу; (3) `QUEST_STEP` без кроків зусиллям; (4) новий запит до того самого гекса дає інший приклад безкоштовно.
- **D2b, документи:** `srv-index.delves { <entranceId>: [mapId] }` виводиться з OPEN-записів `progress.delves`; рівень = `srv-world:<uuid>`; закриття видаляє рівні одним `DELETE`.
- **D2b, схема:** `progress` v15 (14 → 15 прибирає `sealedUntil` і `arrival`); `0009_retire_shared_caves.sql` (`db:push` її не виконує).
- **D2b, міграція:** `installDelveEntrances` (`world/delve-entrances.ts`), ідемпотентна; на копії збереження Олега входи (10,3), (8,6), (10,7), решта обʼєктів ті самі.
- **D2b, адаптери D2a закрито:** виснаження; заглушка печери (404 `NO_WORLD`); `SHARED_CAVE_PROFILES` і 5-й параметр; усі відкриті походи в `srv-index`; `TravelArrival.removed`; `sealedUntil`, порт відродження, `respawn-schedule`; вихід біля свого входу.
- **D2b, веб:** проєкція `delveEntrances` (`status`, `closedUntilDay`, `recommendedCapacity`) без сіду; текст `DELVE_CLOSED` за причиною, «Закрито до дня N», підтвердження при малій Волі.
- **D2b, нестабільні тести:** `dev-route` імпортує лише `router/route-table.ts`; `battle-view.fuzz` — кожен сід окремий тест, 60 партій, таймаут не піднято.
- **D2b, прогони:** 3 повні `pnpm test` без кешу зелені (engine 3153, web 4578, API 406, playwright 40).
- **D2b, відкрите:** (1) слово `sealedUntil` у кроці 14 → 15 і його тесті; (2) дошка квестів без печери — `locationDropContext('cave')`, tier 1; (3) вхід, поставлений фікстурою, без запису в проєкції: без картки стану і підтвердження.
- **D2a, рішення:** журнал D0/D1 відновлено з `git show fc453bd9:docs/architecture/DUNGEON-GENERATOR-PLAN.md`.
- **D2a, рушій:** `ENTER_DELVE`/`LEAVE_DELVE`, `DELVE_OPENED`/`CLOSED`/`FREED`/`REJECTED`; печеру створює лише `ENTER_DELVE`; запечатування 60 с видалено; UTC/5 квестів/3 печери прибрано.
- **D1, рішення:** міграція за зразком `installCampFacilities`; `handleStaticBoardSaveRequest` запускає `validateContent` з чернеткою і нічого не пише при помилці; `cloned-field.ts` клонує будь-який `ServerWorld`, ефекти D6b — після `QUEST_COMPLETED`.
- **D1, профілі:** `DelveProfileSchema` strict (`recommendedCapacity` 1…500, `willTarget` min ≤ max ≤ 500); linter `validate-delves.ts` у `validateContent`; поле входу `construction.delveProfileId`. `CONTENT_VERSION` не змінено, e2e не запускалися.
- **D1, входи (кроків від `camping-entrance`):** north tier 1 (10,3) — 0; west tier 2 (8,6) — 0; south tier 3 (10,7) — 0. Перший вхід не переміщено.
- **D1, шлях `tier`:** `travelWorld` → `create(location, entranceProfileId)` → `createServerWorld` → `params { tier }` → дескриптор → `DropContext.mapTier`.
- **D1, обмеження (закрив D2):** (1) три входи в одну печеру; (2) печера до вибору входу — спільний профіль tier 1; (3) вихід біля (10,3); (4) старі карти `silesia` не перебудовуються.
- **Після D0:** контракти рахують номінальну Волю. REQ-DELVE-019 (D6): кемп → вхід → рівень 1 → кемп ≤ 50. Базовий герой (50 Волі, без телепорту) не мусить пройти жоден похід. Гори-барʼєри недосяжні.
- **D0, рішення:** D5 і D7 тримають бюджет; не сходиться — правимо дані моделі, не правило. Вільні гекси з камінням (14–19) — діагностика, не контракт. План лежить у `docs/architecture/`.
- **D0, REQ-BOARD-008:** SCOUT 1 + ATTACK 2 за загін; найгірший похід 48 з 50 на 500 сидах (було 44; загін на маршруті в 161 сиді), 50 з 50 на 5000; `CAVE_MODEL` не змінено.
- **D0, зміни:** `loop` (`pieces/blobs.ts`): замикальний перешийок не торкається інших; sha256 збігаються (500 сидів × 3 моделі + 3 креслення). Видалено `DungeonBoardDescriptor`, `boardSeed`, `GENERATION_VERSION`, `defaultRandom`; фон тайла від координат.
- **D0, відкрите:** `initialTileImage` — рядок, код бере один символ; `generateTiles` використовує лише `WorldGenerator` (D0 не чіпає).
