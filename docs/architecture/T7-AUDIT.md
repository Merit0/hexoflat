# T7 — аудит моделі дошка / токени / актори / система

Ціль: `T4C-TARGET.md` (весь), цикл `TRANSITIONS-PLAN.md` §0. Кожен чат T7-n — чистий чат CC без контексту робіт, лише читання.

## Правила кожного чату T7-n

- Вердикт на кожне твердження: **виконується / порушено / частково**; доказ — file:line (для «виконується» — тест, правило lint або скан, що це тримає; для «порушено» — кожне місце); «не знайдено», де шукали й нічого немає.
- Запити з виміру T7-0 — лише стартові: широкі (S1 `'TOP'`, S7 `.kind ===`, C12) звузити.
- Серйозність: **критичне** — ламає модель або дані (два екземпляри токена, приховане до клієнта, запис повз крупʼє, старий формат); **суттєве** — розгалуження за ключем, видом чи префіксом id замість даних, правило без tableRule; **дрібне** — назви, документи.
- Прийняте: лише після вердикту «порушено» чи «частково» — grep журналу `TRANSITIONS-PLAN.md` за файлом чи правилом; якщо там рішення Олега лишити — «прийнято (дата)», у звіті окремо.
- Мутаційна перевірка: кандидати області (§2 нижче; «Я-1» = пункт 1 області Я) — у тимчасовому `git worktree` поза репо (`/tmp/hexoflat-t7-<n>`), зламати правило → запустити лише названий тест чи скан → записати «впав / не впав»; копію видалити `git worktree remove`. Робоче дерево Олега не чіпати. Повний набір тестів не запускати (зелений на T6b-4); e2e не запускати.
- Звіт: таблиця твердження → вердикт → серйозність → доказ; мутації; порушення за серйозністю (прийняті окремо). Відповідь Олегу українською.

## Поділ (за виміром T7-0; затверджує Олег)

| Чат   | Область                                                       | Твердження                                                                                               | Мутації (§2)                                                                                                     | Місць (прод, оцінка T7-0)         |
| ----- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| T7-1  | Ядро: реєстр, id, форма дошки                                 | S1, S3, S4, S5, S6, S8, S19, C1, I1, I2                                                                  | Я-1, Я-2                                                                                                         | ≈ 140 + модель дошки ≈ 790 рядків |
| T7-2  | Ядро: шар команд, крупʼє, події, правило стояння              | S2, S12, S14, I3, I4, C2                                                                                 | Я-3, Я-4, I9-кандидат actorStands                                                                                | ≈ 145                             |
| T7-3  | Бій                                                           | S11, S13, S15, S16, C8, C9, C10, C11, I6                                                                 | Б-1…Б-4                                                                                                          | ≈ 150                             |
| T7-4  | Світ: джерела, фабрика, власник, статичні дошки, відхилення C | C3, C4, C5, C6, C12, I10, C*                                                                             | С-3, С-4                                                                                                         | ≈ 115                             |
| T7-5  | Світ: герой, presence, journey, перенесення                   | S10, S17, C7, I5                                                                                         | С-1, С-2                                                                                                         | ≈ 150                             |
| T7-6  | API і збереження                                              | S9, S20, I8                                                                                              | А-1…А-4 (потрібні Postgres `hexoflat_test` і `pnpm install` у копії; якщо недоступно — «не виконано» з причиною) | ≈ 110                             |
| T7-7  | Приховане: проєкції рушію, відправка API, прийом у web        | S21, I7, web-частина S6                                                                                  | В-1…В-3                                                                                                          | ≈ 50 + ≈ 620 рядків проєкцій + 19 |
| T7-8a | Дані замість коду в рушії, ч. 1                               | I9 (content, utils, abstraction, registry, map), S7                                                      | —                                                                                                                | ≈ 90                              |
| T7-8b | Дані замість коду в рушії, ч. 2                               | I9 (boards, game-resolvers, inventory, factory, chests, інші, світ/підземелля/квести/портал/загони ≈ 35) | —                                                                                                                | ≈ 85                              |
| T7-9  | Web: лише малює                                               | I9 web, web-частина C11 і S13                                                                            | В-4                                                                                                              | ≈ 150                             |
| T7-10 | tableRule і знімки                                            | I11, S18                                                                                                 | tableRule-кандидат                                                                                               | ≈ 90                              |

S22 (e2e лише в останньому чаті T4c) — процес, у коді не перевіряється; знято. Звід вердиктів T7-1…T7-10 робить радник у цьому файлі (§3).

## §2. Вимір T7-0 (звіт CC дослівно)

Нічого не змінював, вердиктів не даю. Цифри нижче — це кількість збігів grep, а не кількість порушень.

- Де шукав: packages/engine/src, apps/api/src, apps/web/src.
- Як рахував: «прод» — файли без тестів, test-setup, test-support і fixture. Формат: усього збігів (рушій / API / web, кількість файлів) · тести.

Області:

- Я — ядро: токени й дошки;
- Б — бій;
- С — світ і переходи;
- А — API і збереження;
- В — web і проєкція.

1. Твердження

§0 Цикл

id: C1
Твердження: Екземпляр токена: id дошка:c:r / дошка:tN, ключ, координати — у
стані дошки
Обл.: Я
Де шукати: mintTokenId|tokenSourceIdOf|nextTokenSerial, tokens/source-id.ts:8
Місця: 57 (55/0/2, 28) · 34
Що вже перевіряє: REQ-ID-01..05 (battle-token-ids.test.ts:29,
token-ids-unique.test.ts:127, delve-final-ids.test.ts:103,
drawn-token-ids.test.ts:11, seeker-board.test.ts:109)
────────────────────────────────────────
id: C2
Твердження: Тип токена (спрайт, теги, дії) — у контенті
Обл.: Я
Де шукати: actorStands|contentKey(|TOKEN_UNKNOWN_KEY, content/content-schema.ts
Місця: 47 (47/0/0, 24) · 61
Що вже перевіряє: REQ-TOK-01/03/04
────────────────────────────────────────
id: C3
Твердження: Контракт переходу — у даних токена
Обл.: С
Де шукати: resolveTransition|transitionBoard|transitionContractOf
Місця: 17 (17/0/0, 6) · 14
Що вже перевіряє: transition-contract.test.ts,
transition-contract.characterization.test.ts
────────────────────────────────────────
id: C4
Твердження: Джерело дошки STATIC · RECIPE · POOL — у контенті
Обл.: С
Де шукати: kind: 'STATIC'|'RECIPE'|'STORED'|'POOL'
Місця: 13 (12/1/0, 7) · 25; 'POOL' — 0 збігів
Що вже перевіряє: REQ-JR-05/07 (open-board.test.ts:29,111)
────────────────────────────────────────
id: C5
Твердження: Одна фабрика дошки
Обл.: С
Де шукати: openBoard(|buildStaticBoard(|runBoardPipeline(|createDelveWorld(|battleFieldOf(,
world/open-board.ts:125-146
Місця: 34 (23/5/6, 22) · 145
Що вже перевіряє: REQ-REG-10 скан (game-bridges.static.test.ts:129)
────────────────────────────────────────
id: C6
Твердження: Власник дошки WORLD · VISIT · BATTLE — у стані
Обл.: С
Де шукати: boardOwnerOf|isSeekerBoardId|'VISIT'|owner:, world/board-owner.ts
Місця: 39 (37/2/0, 13) · 25
Що вже перевіряє: REQ-JR-07 (open-board.test.ts:36-66)
────────────────────────────────────────
id: C7
Твердження: Стек подорожі виводиться зі стану, окремо не зберігається
Обл.: С
Де шукати: journeyOf(|closedVisitBoards|returnHexOf, world/journey.ts:74
Місця: 40 (39/1/0, 16) · 22
Що вже перевіряє: REQ-JR-01/02/03/08 (journey-matrix…:7,
journey.integration.spec.ts:471,646, journey.test.ts:59)
────────────────────────────────────────
id: C8
Твердження: Результат — подія на дошці-джерелі
Обл.: Б
Де шукати: closeBattle(|settleDefeat|GRAVE
Місця: 30 (19/2/9, 21) · 48
Що вже перевіряє: REQ-BT-10/17 (battle-close-characterization.test.ts:280,
squad-battle.test.ts:151)
────────────────────────────────────────
id: C9
Твердження: Актор керує своїми токенами командою
Обл.: Б
Де шукати: actInBattle|actInWorld|ActorCommand, actors/actor-command.ts
Місця: 16 (16/0/0, 5) · 17
Що вже перевіряє: REQ-SYS-01/02 (actor-system.test.ts:116,173)
────────────────────────────────────────
id: C10
Твердження: Система режиму: ініціатива, черга
Обл.: Б
Де шукати: grantTurn|initiative|'NEXT'|run-enemy-turn
Місця: 25 (16/0/9, 15) · 48
Що вже перевіряє: REQ-SYS-01
────────────────────────────────────────
id: C11
Твердження: Усе на дошці — токени; серця й щити — стан токена; черга — стан
системи
Обл.: Б
Де шукати: .hearts|.shields|setShields|shieldsOf(
Місця: 58 (34/0/24, 18) · 49
Що вже перевіряє: REQ-BT-16 скан (participants.static.test.ts:94,152)
────────────────────────────────────────
id: C12
Твердження: Токен не знає назви локації; умови дії перевіряє рушій
Обл.: С
Де шукати: map/route-name.ts, каталог дошок; canEnter(|NOT_ADJACENT|requiresKey
Місця: назва — 0; умови — 57 (48/0/9, 34) · 76
Що вже перевіряє: —

T4C-TARGET §1–§5

id: S1
Твердження: Усі дошки однієї форми 18×17, три шари TOP / COVERED / ACTOR
Обл.: Я
Де шукати: 'ACTOR'|'COVERED'|'TOP'|TokenLayer|BATTLE_FRAME, map/models/*
Місця: 132 (123/1/8, 34) · 127
Що вже перевіряє: REQ-TS-01 (board-token-store.test.ts:43), REQ-BT-05
────────────────────────────────────────
id: S2
Твердження: Значення «можна стати» — у типі токена; одне правило в рушії з
перекриттям
Обл.: Я
Де шукати: canActorStand|actorMayStandOn|standOverride|actorStands,
boards/actor-stand.ts:14-22
Місця: 19 (19/0/0, 6) · 13
Що вже перевіряє: REQ-STAND-01 (actor-stand.test.ts:34), REQ-BT-19
(battle-stand.test.ts:25)
────────────────────────────────────────
id: S3
Твердження: Дошка не тримає обʼєктів токенів, не знає видів, нічого не командує
Обл.: Я
Де шукати: map/models/hex-map-model.ts (403 рядки), hex-tile-model.ts (221),
board-token-store.ts (112), token-registry.ts (51)
Місця: 4 файли, близько 790 рядків; registry у дошці — 4 збіги
Що вже перевіряє: REQ-TOK-01 / REQ-CMD-03 (token-commands.static.test.ts:182)
────────────────────────────────────────
id: S4
Твердження: Дошка відповідає лише на просторові питання
Обл.: Я
Де шукати: boards/board-queries.ts (175), neighbo|board-queries
Місця: 105 (94/0/11, 41) · 146
Що вже перевіряє: board-queries.characterization.test.ts
────────────────────────────────────────
id: S5
Твердження: Власник WORLD / VISIT / BATTLE; туман — у клітинці
Обл.: Я+С
Де шукати: fog у boards/, map/, world/board-fog.ts
Місця: 36 (36/0/0, 11) · 74
Що вже перевіряє: REQ-BOARD-014 (fog-all-maps.test.ts:33)
────────────────────────────────────────
id: S6
Твердження: Один реєстр на гру; дошки тримають лише id; перенесення не копіює
Обл.: Я
Де шукати: TokenRegistry|gameBoardsOf|GameBoards.ofBoard|new GameBoards;
перенесення: carryHero|transferHero|moveTo(|structuredClone|.clone(
Місця: 67 (40/22/5, 27) · 31; перенесення 92 (77/8/7, 40) · 111
Що вже перевіряє: REQ-REG-01..09; ESLint TOKEN_RULES (eslint.config.js:72-99)
────────────────────────────────────────
id: S7
Твердження: Правила читають властивості й стан з токена; дошку питають лише
«де»
Обл.: Я
Де шукати: hexobjectKey ===|.kind ===|EHexobjectGroup.
Місця: дуже широкий запит: 501 (295/3/203, 177); уточнений розподіл — I9
Що вже перевіряє: REQ-TOK-02 (token-on.test.ts:35), ESLint no-tile-token-read
────────────────────────────────────────
id: S8
Твердження: Id унікальні між дошками; формати; немає запасного c:r:key; id
дошки унікальний для екземпляра
Обл.: Я
Де шукати: :covered|:t${|c:r:key|boardIdOf
Місця: 17 (13/1/3, 14) · 16
Що вже перевіряє: REQ-ID-02 (token-ids-unique.test.ts:128), REQ-ID-05
────────────────────────────────────────
id: S9
Твердження: Реєстр зберігається частинами: дошка — з документом, герой — з
героєм
Обл.: А
Де шукати: savedTokenFields|toBoardDocument|board-world-document|heroToken
Місця: 13 (5/2/6, 6) · 29
Що вже перевіряє: REQ-REG-04/05/07 (game-boards-loading.test.ts:152-217)
────────────────────────────────────────
id: S10
Твердження: Гравець — актор із токеном героя
Обл.: С
Де шукати: 'PLAYER'|actor: '|TokenActor (разом з S11)
Місця: 87 (84/3/0, 32) · 108
Що вже перевіряє: REQ-HERO-02 (hero-token.test.ts:112)
────────────────────────────────────────
id: S11
Твердження: ШІ — актор із токенами ворогів
Обл.: Б
Де шукати: те саме, що S10
Місця: (у S10)
Що вже перевіряє: REQ-SYS-02
────────────────────────────────────────
id: S12
Твердження: Лише крупʼє ставить і прибирає (перелік випадків)
Обл.: Я
Де шукати: TOKEN_ACTOR_REFUSED|placeToken(|removeToken(,
world/token-commands.ts:59
Місця: 38 (38/0/0, 19) · 23
Що вже перевіряє: REQ-CMD-02 (token-commands.test.ts:235), REQ-ACT-05..07
────────────────────────────────────────
id: S13
Твердження: Смерть: той самий токен, стан «вбитий», спрайт із контенту, ACTOR →
TOP, на останки не ступити, огляд як у скрині, лут у стані, «Залишити бій»
несе той самий токен у табір
Обл.: Б
Де шукати: battle/participants.ts:262-282, remainsSpritePath, fallen,
battle-board.ts:104-120, battle-document.ts:29-82
Місця: 34 (14/1/19, 12) · 43
Що вже перевіряє: REQ-HERO-01/08 (battle-world.test.ts:35,286),
REQ-LOOT-077/078 (collect.test.ts:95,112), REQ-ID-01
(battle-token-ids.test.ts:40)
────────────────────────────────────────
id: S14
Твердження: Усі зміни — команди з подіями TOKEN_*; прямих змін немає
Обл.: Я
Де шукати: TOKEN_PLACED|MOVED|REMOVED|STATE_CHANGED
Місця: 14 (13/0/1, 4) · 40
Що вже перевіряє: REQ-CMD-01 (token-commands.test.ts:104), REQ-CMD-05/07 скан
────────────────────────────────────────
id: S15
Твердження: Система вирішує, чий хід
Обл.: Б
Де шукати: grantTurn|NOT_YOUR_TURN|BATTLE_OPEN,
battle/battle-turn-system.ts:44-76
Місця: 40 (30/3/7, 24) · 44
Що вже перевіряє: REQ-SYS-01
────────────────────────────────────────
id: S16
Твердження: Хід ШІ — команда-сигнал «система, далі»
Обл.: Б
Де шукати: 'NEXT', run-enemy-turn
Місця: (у S15)
Що вже перевіряє: REQ-SYS-02
────────────────────────────────────────
id: S17
Твердження: Вхід у браму чи бій: той самий id героя; presence і journeyOf — з
токена
Обл.: С
Де шукати: presenceOn|worldPresenceOf|heroJourneyOf|standHeroOn|heroCellOf,
world/board-arrival.ts:38, world/hero-token.ts:55-83
Місця: 58 (51/7/0, 17) · 43
Що вже перевіряє: REQ-HERO-03/05/06 (hero-presence.test.ts:84,107, скан
hero-presence.static.test.ts:86), REQ-JR-12
────────────────────────────────────────
id: S18
Твердження: Знімки ідентичні з точністю до id (normalizeTokenIds)
Обл.: Я
Де шукати: normalizeTokenIds
Місця: прод 0 · 29
Що вже перевіряє: знімки REQ-ACT/REQ-JR/REQ-BT/STATIC-BOARD/REQ-GEN
────────────────────────────────────────
id: S19
Твердження: Генератор одразу дає id дошки; mintTokenId працює на всіх дошках
Обл.: Я
Де шукати: mintTokenId|boardId:
Місця: 59 (55/1/3, 36) · 162
Що вже перевіряє: REQ-GEN-ID-01..06
────────────────────────────────────────
id: S20
Твердження: Старих форматів немає
Обл.: А
Де шукати: legacy|upcast|SAVE_FORMAT_UNSUPPORTED; world-documents.ts:72,89,
world-index.ts:37
Місця: 27 (4/0/23, 11) · 146; версії форматів — 59 (27/29/3, 17)
Що вже перевіряє: REQ-SAVE-14/25 скан (save-format.static.test.ts:57),
REQ-SAVE-01..27
────────────────────────────────────────
id: S21
Твердження: Приховане не доходить до клієнта
Обл.: В
Де шукати: client-projection.ts (187), battle/projection.ts (183),
quests/projection.ts (115), delve-projection.ts (73), client-token-events.ts
(62); API world.service.ts:337-619, quest-run.service.ts:140-189
Місця: 32 (19/13/0, 7) + близько 620 рядків проєкцій
Що вже перевіряє: projection.test.ts:56, seeker-secrets.test.ts:10, REQ-TS-03,
REQ-CMD-04/06, REQ-BT-04, crit-override.test.ts:116
────────────────────────────────────────
id: S22
Твердження: e2e лише в останньому чаті T4c
Обл.: —
Де шукати: процес, у коді не перевіряється
Місця: 0
Що вже перевіряє: —

Інваріанти з рядка T7

id: I1
Інваріант: Один TokenRegistry на гру
Обл.: Я
Де шукати: = S6, world/game-boards.ts:15,42
Місця: 67
Що вже перевіряє: ESLint eslint.config.js:74, REQ-REG-01
────────────────────────────────────────
id: I2
Інваріант: Дошка не тримає ні обʼєкта токена, ні посилання на реєстр чи гру
Обл.: Я
Де шукати: map.tokens.registry|GameBoards.ofBoard|gamesOfRegistries,
board-token-store.ts:24-110, game-boards.ts:12-26
Місця: 17 (16/0/1, 8) · 27
Що вже перевіряє: частково REQ-REG-03 (board-token-store.test.ts:91)
────────────────────────────────────────
id: I3
Інваріант: Жодного запису токена поза шаром команд
Обл.: Я
Де шукати: виклики команд
placeToken|moveToken|removeToken|changeTokenState|restoreTokenState|carryHero|…;
прямі записи tile.tokenId =|.hold(|.release(
Місця: 80 (78/2/0, 27) · 47; прямі записи 30 (25/2/3, 19) · 77
Що вже перевіряє: REQ-CMD-05/07, REQ-BT-17 скан
(token-commands.static.test.ts:141,202,236), ESLint holdToken
────────────────────────────────────────
id: I4
Інваріант: Лише крупʼє ставить і прибирає
Обл.: Я
Де шукати: = S12
Місця: 38
Що вже перевіряє: REQ-CMD-02
────────────────────────────────────────
id: I5
Інваріант: Герой — один екземпляр на всіх дошках (світ, VISIT, BATTLE, Seeker)
Обл.: С
Де шукати: = S17, hero-token.ts:55-83, seeker-commands.ts, battle-world.ts
Місця: 58 + 9 викликів carryHero/transferHero
Що вже перевіряє: REQ-HERO-01 (hero-presence.test.ts:62), REQ-ACT-01..04,
REQ-JR-12
────────────────────────────────────────
id: I6
Інваріант: Загиблий учасник — той самий токен зі станом «вбитий»
Обл.: Б
Де шукати: = S13
Місця: 34
Що вже перевіряє: REQ-HERO-01, REQ-ID-01
────────────────────────────────────────
id: I7
Інваріант: Приховане не доходить до клієнта
Обл.: В
Де шукати: = S21
Місця: близько 50 + проєкції
Що вже перевіряє: див. S21
────────────────────────────────────────
id: I8
Інваріант: Немає читача старого формату чи апкастера
Обл.: А
Де шукати: = S20; web quest-card-content.ts:9 legacyQuestCard;
battle/shield-stats.ts:19
Місця: 27 · 146
Що вже перевіряє: REQ-SAVE-14/25 скан
────────────────────────────────────────
id: I9
Інваріант: Немає розгалужень за ключем, видом чи префіксом id там, де відповідь
має бути в даних або документі дошки
Обл.: Я / С / Б / В
Де шукати: hexobjectKey ===|!==, === HEXOBJECT_KEYS., EHexobjectGroup.,
startsWith('seeker…, isSeekerBoardId( (без _.content.ts)
Місця: близько 290: рушій без бою і світу ≈ 140 (content 33, utils 23, boards
15, abstraction 12, registry 10, map 10, game-resolvers 9, inventory 8,
factory 6, chests 5, інші ≈ 9); світ, підземелля, квести, портал, загони ≈
35; web ≈ 110; API 2; префікси — 20 (15/3/2, 13)
Що вже перевіряє: лише web REQ-BT-20 (creature-sprites.static.test.ts:37); для
рушію скану немає
────────────────────────────────────────
id: I10
Інваріант: Статичні дошки — через ту саму фабрику; префікс = назва креслення
Обл.: С
Де шукати: open-board.ts:125, build-static-board.ts,
static-board-document.ts:181-188
Місця: у C5 + 2 файли
Що вже перевіряє: static-board-document.test.ts:120,152 (STATIC-BOARD),
REQ-BOARD-012
────────────────────────────────────────
id: I11
Інваріант: Кожна механіка, що змінює дошку, має tableRule
Обл.: Я+С
Де шукати: оголошення tableRule: порівняти з 27 файлами, що викликають команди
токенів (I3)
Місця: 56 оголошень у 26 файлах · 19
Що вже перевіряє: лише частково: seeker-content.test.ts:28,
quests.content.test.ts:53, dimension-rules.test.ts:47,
battle-catalogue.test.ts:19; загального скану немає
────────────────────────────────────────
id: C_
Інваріант: Відоме відхилення C (власник VISIT за префіксом seeker:)
Обл.: С
Де шукати: isSeekerBoardId|seeker:|quest-run; board-owner.ts:10, journey.ts:84
Місця: 16 (10/6/0, 11) · 9
Що вже перевіряє: —

2. Кандидати для мутаційної перевірки (до 4 на область)

У кожному рядку: що зламати → який тест чи скан мав би впасти.

Я — ядро: токени й дошки

1. game-boards.ts:15: давати кожній дошці свій new TokenRegistry() → REQ-REG-01 (game-boards.test.ts:105), REQ-TOK-02 (token-on.test.ts:35).
2. token-registry.ts:38: прибрати if (!this.accepts(token)) throw → REQ-REG-02 (game-boards.test.ts:129), REQ-ID-05 (seeker-board.test.ts:109).
3. token-commands.ts:59-60: пропускати не-крупʼє → REQ-CMD-02 (token-commands.test.ts:235).
4. Пряма зміна tile.tokenId або holdToken у файлі-місці, наприклад portal/portal-placement.ts:45 → REQ-CMD-05 (token-commands.static.test.ts:142) + ESLint eslint.config.js:89-93.

Б — бій

1. participants.ts:273: для вбитого створювати новий токен з іншим id → REQ-HERO-01 (battle-world.test.ts:35), REQ-ID-01 (battle-token-ids.test.ts:40).
2. participants.ts:280-282: не переносити останки з ACTOR у TOP → REQ-HERO-01 («moves remains to TOP»).
3. battle-board.ts:120: прибрати collectBlocks → REQ-LOOT-077 (collect.test.ts:95).
4. battle-turn-system.ts:44: завжди повертати null → REQ-SYS-01 (actor-system.test.ts:116).

С — світ і переходи

1. hero-token.ts:75 (transferHero): переносити копію {...token} → REQ-HERO-01 (hero-presence.test.ts:62).
2. board-arrival.ts:38 (presenceOn): брати збережене місце, а не токен → REQ-HERO-03 (hero-presence.test.ts:84), REQ-JR-01.
3. board-owner.ts:21: STATIC → 'VISIT' → REQ-JR-07 (open-board.test.ts:36-56).
4. static-board-document.ts:188: прибрати throw → STATIC-BOARD (static-board-document.test.ts:152).

А — API і збереження (тести API потребують Postgres hexoflat_test і pnpm install у worktree)

1. world-documents.ts:89: прийняти будь-який формат бою → REQ-SAVE-06 (battle-collect.integration.spec.ts:147).
2. world-documents.ts:72: прийняти вбудований бій → REQ-BT-15 (world.integration.spec.ts:976).
3. Додати в прод рушію читач без версії або з назвою retired → REQ-SAVE-14/25 (save-format.static.test.ts:57).
4. world-index.ts:37: не відхиляти чужий індекс → тест REQ-SAVE-01..07, конкретний назве T7-6.

В — web і проєкція

1. battle/projection.ts:86: прибрати delete copy.seed → projection.test.ts:57.
2. client-projection.ts:47: лишати hiddenObject → REQ-TS-03 (client-projection-bytes.integration.spec.ts:27) або client-projection.test.ts.
3. client-token-events.ts:15: не фільтрувати за туманом → REQ-CMD-04 (delve-fog.integration.spec.ts:432), REQ-CMD-06.
4. apps/web/src/render/creature-sprites.ts: назвати вид ворога в коді → REQ-BT-20 (creature-sprites.static.test.ts:37).

I9 у рушії і I11: скану немає. Кандидати:

- замінити читання actorStands у actor-stand.ts:14 перевіркою ключа loot. Очікую, що тест не впаде, — це T7-8 має підтвердити;
- прибрати tableRule з правила виміру → dimension-rules.test.ts:47.

## §3. Результати

| Чат | Дата | Критичних | Суттєвих | Дрібних | Прийнятих | Мутації (впало / усього) |
| --- | ---- | --------- | -------- | ------- | --------- | ------------------------ |
