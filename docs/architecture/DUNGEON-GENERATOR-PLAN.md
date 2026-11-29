# Path of Will — Генератор підземель: план (D0–D9), редакція 2 (25.11.2026)

**Гілка:** `dungeons-generator-implementation` (Олег уже створив). Жодна фаза не створює гілок і не робить `git commit`.
**Одна фаза = один чат агента** з промптом із §9. Правила для агента — §7.
**Журнал:** [DUNGEON-GENERATOR-JOURNAL.md](./DUNGEON-GENERATOR-JOURNAL.md).
**Спирається на:** `docs/BOARD-GENERATOR-PLAN.md` (V0–V7), звіт розвідки R0 (`docs/audits/dungeon-generator-recon-r0-2026-11-25.md`), звіти D0–D2c.

<!-- prettier-ignore-start -->

---

## 0. Суть на одній сторінці

1. **Генератор дошок пройшов аудит.** Конвеєр, реєстри й `CAVE_MODEL` працюють. Дошка печери схожа на дошку: у середньому 4.2 прохідних сусіди, лише 7 % гексів мають ≤ 2 сусідів, тестів 358 зелених. Генератор лишаємо і лише доробляємо: тести, дрібні борги, параметри.
2. **Нове — це Похід (`Delve`).** Похід — це стан одного входу: рівні, позиція героя, статус. Дошки рівнів будує наявний конвеєр.
3. **Стан належить входу, а не героєві.** Вхід проходить стани: `FREE` → `OPEN` → `CLOSED до дня N` → `FREE`. Ліміту відкритих походів немає, кількість обмежує Воля.
4. **Похід = рівні:** рівень загадки входу → 0..N рівнів печери (`caveLevels`) → рівень боса. Кількість рівнів визначає кидок сіду в межах профілю входу.
5. **Один механізм «тригер → ефект»** обслуговує загадку входу, ключ, скриню з охороною й портал після боса.
6. **Відкат вимірюється ігровими днями.** Ігровий день закінчується, коли герой витратив 500 Волі.

---

## 1. Рішення Олега (24–25.11.2026)

| # | Рішення |
| --- | --- |
| R1 | Похід за замовчуванням: загадка входу, печера, печера з босом. Кількість рівнів випадкова; деякі походи після загадки одразу ведуть до боса. |
| R2 | Перший рівень починається з загадки профілю на тій самій дошці, без ворогів і без маркера запуску. Перший тип — `secret-path` із різною складністю послідовностей. |
| R3 | Герой заходить лише з головної карти виміру. Вхід — об'єкт (двері, діра, дупло). |
| R4 | Зараз один тип походу — печера. На `silesia` 3 входи, кожен зі своїм профілем. |
| R5 | Підземелля — лише Underworld. Earth = Гайок / Grove, Heaven = Святилище / Sanctum — пізніше. Nowhere не має ні карт, ні походів. |
| R6 | Рівень походу задає вхід. Вкладені рівні не ростуть або ростуть мало. |
| R7 | Жетони не рухаються. Вартовий має зону видимості; крок у зону → бій. Кілька активованих загонів → **один бій**. |
| R8 | Туман як на всіх картах (радіус; речі можуть збільшувати). Не по регіонах. |
| R9 | ≤ 1 скриня на рівень. Скриня може мати охорону. Ключ і замкнений спуск — так. |
| R10 | Вихід: через вхід рівня 1 або портал після боса. Сувій повернення працює, якщо навичку відкрито в Path і сувій є. Смерть → кемпінг. |
| R11 | Воля платна. Відпочинок — лише біля вогнища в кемпінгу. |
| R12 | Вихід через вхід → похід видаляється. Сувій поза боєм → похід `OPEN`, повернення в те саме місце. Сувій у бою = втеча → `CLOSED`. |
| R13 | Смерть, втеча, перемога над босом → `CLOSED` на 1 ігровий день. Потім вхід генерує новий похід. |
| R14 | Ігровий день закінчується лише після 500 витраченої Волі (усі причини). Північ UTC, 5 квестів, 3 печери — прибрано. |
| R15 | Ліміту відкритих походів немає; обмежує Воля. |
| R16 | Перехід між рівнями — об'єкт `descent` з власним спрайтом. Квест на переході — рідко, пізніше. |
| R17 | Генератор не ставить мобів чужого виміру без явного `allowForeign`. |
| R18 | Втрати при смерті — поза генератором. Зараз інвентар і Воля лишаються. |
| R19 | Бюджет Волі — **міра складності, не гарантія**. Похід може коштувати більше за запас героя. |
| R20 | Максимальний запас Волі = 500. Речі, що знижують вартість дій, — другий шлях прогресу. |
| R21 | Телепорт — навичка з Path; ціна й навичка не змінюються. Правила порталу в поході змінює D4. Новачок телепорта не має. |
| R22 | **Підземелля — про думати.** Спершу світ; спроба, поразка, ріст, повернення. Поразка — частина навчання. |
| R23 | **Крок зусиллям.** Воля = 0 поза кемпом → лише кроки; крок = правильна відповідь на приклад; хибна → кроку немає, новий приклад. Дії потребують Волі. |
| R24 | Для входу достатньо ціни входу. Воля < `recommendedCapacity` → попередження з підтвердженням, не заборона. |
| R25 | **Відступ безкоштовний** (рішення архітектора, D3): підйом на попередній рівень і вихід через вхід рівня 1 коштують 0 Волі. Спуск (`descent`) коштує Волю. Так герой з 0 Волі завжди може вийти кроками зусиллям. |

Уточнення з попередньої редакції (чинні):

- R4/Q2: загони входів — наявні `lone-skeleton`, `skeleton-pack`; бос — `bone-court`. Творець потім змінить дані.
- R14/Q1: дошка квестів, ціна Refresh і викуп унікалів працюють від нового дня.
- R16: `descent` схожий на вхід у печеру; квест на переході залежить від сценарію. `transitionQuestChance` уже в профілі, логіка — після D6.
- R19: герой росте (Path, речі, квести); дорогий похід проходить за кілька заходів: виходить сувоєм і повертається.
- R20: речі знижують вартість кроку й взаємодії у світі та в бою. Стеля 500 обмежує й `willTarget`.
- R21: сувій коштує Волі; W2/W3 закрито цим рішенням.
- R22/W5: новачок не мусить пройти tier 1. Досить зайти, спробувати загадку входу, відкрити частину карти, можливо знайти скриню без охорони. Розв’язання загадки йому не гарантовано.
- R23: «втома» (якщо плейтест покаже зловживання) — кожні 5 кроків поспіль приклад складніший.
- W4 (пропозиція): дія коштує не менше 1 Волі; крок — не менше 1 (0.5, якщо Воля дробова).
- REQ-DELVE-018 рахує кроки + дії + SCOUT/ATTACK загонів на найкоротшому маршруті вхід → бос.

---

## 2. Поточний стан коду (факти зі звітів D0–D2c)

| Тема | Факт |
| --- | --- |
| Профілі | `content/delves/*.ts`, Zod `DelveProfileSchema`; 3 входи на `silesia`: (10,3) north, (8,6) west, (10,7) south |
| Стан | `DelveRecord` на (герой, вхід); `FREE` = немає запису |
| Команди / події | `ENTER_DELVE`, `LEAVE_DELVE`; `DELVE_OPENED`, `DELVE_CLOSED {DEATH\|BOSS\|FLEE}`, `DELVE_FREED {LEFT\|COOLDOWN\|LEVEL_LOST}`, `DELVE_REJECTED` |
| Документи | рівень = `srv-world:<uuid>` (новий UUID на кожне відкриття); `srv-index.delves = { <entranceId>: [mapId] }`; закриття видаляє всі рівні одним запитом |
| Сід | `derive(heroId, entranceId, openCounter)` + серверний секрет; на клієнт не йде |
| День | 500 Волі, подія `GAME_DAY_STARTED`; стеля запасу 500 |
| Нуль Волі | крок — лише крок зусиллям (D2c); дії відмовляють `INSUFFICIENT_WILL`; виснаження видалено повністю |
| Проєкція | `delveEntrances` (стан, день, рекомендована Воля), без сіду; `progress` v15 |
| e2e | spec походу: `e2e/slow/board/delve.spec.ts`; запуск: `E2E_INCLUDE_SLOW=1 sh scripts/pre-push-e2e.sh e2e/slow/board/delve.spec.ts` |
| Дошка квестів | без відкритого походу бере tier 1 |
| Крок зусиллям | `REQUEST_EFFORT_STEP`, `ANSWER_EFFORT_STEP`; `EFFORT_CHALLENGE_ISSUED`, `EFFORT_ANSWER_WRONG`, `HERO_MOVED`, `EFFORT_STEP_REJECTED`; стан `progress.effort` лише на сервері, проєкція `effortChallenge` без відповіді |
| Крок зусиллям: винятки | безкоштовний крок Smart Step при 0 Волі лишається `WORLD_STEP` без прикладу; поле Шукача (`QUEST_STEP`) кроків зусиллям не має; приклад не змінює історію Залу Знань |
| Документ рівня | похід зберігає повний документ кожного рівня (`srv-world:<mapId>`), а не «сід + зміни» |
| `LocationKey` `cave` | вид дошки, а не ключ стану |
| Шанси в профілях | `transitionQuestChance` `1/12`, `chestChance` `1/2`, `guardedChestChance` `1/3`, `dimension` `UNDERWORLD` |
| `WHERE` | закритий Zod-об'єкт, не реєстр; `TERRAIN` має `tableRule` |
| Брами (R0) | вписані в код; борг поза планом, не чіпаємо |
| Портал (R0 → D4) | із DUNGEON односторонній; вихід порталом замінює печеру; сувій у бою відмовляє |
| Вартові (R0 → D5) | `visionRange` ніхто не читає; watcher лише `archer-watch`; 1 токен → 1 бій |
| Квест (R0 → D6) | seeker працює лише на клонованому полі; «завершення → зміна дошки» немає; вхід у код також `quests/world-entrances.ts:61,78` |
| Виклик ефектів (D6) | `reveal-object`: загадка входу, бос; `remove-object`, `clear-fog`: квест; `start-battle`: квест, скриня з охороною; `unlock`: ключ |
| Скриня (R0 → D7) | ролиться під час створення світу; засідка хибної скрині — stub; див. також `quests/seeker-content.ts:17` |
| Лут боса (R0 → D8) | уже є: монети, унікал 5 %, alien |

---

## 3. Модель

### 3.1 Профіль входу

```ts
DelveProfile {
  id, version, dimension,            // NOWHERE заборонено
  kind: 'dungeon',                   // згодом 'grove' | 'sanctum'
  tier, caveLevels: [min, max],      // печер без боса між загадкою і босом
  entryRecipe, caveRecipe, bossRecipe,
  squadSpacing, squads: [{ squad, spot, minSteps, bossSpot?, guardsChest? }],
  boss: { squad },
  entryPuzzle: { kind: 'secret-path', hintSteps, rulePool },
  transitionQuestChance,             // пізніше
  chestChance, guardedChestChance,   // D7
  cooldownDays: 1,
  recommendedCapacity, willTarget: [min, max],
  allowForeign: [],
}
```

Пороги, погоджені після симуляції D9a й уточнені за ширшими вибірками A5:

| Вхід | `recommendedCapacity` | `willTarget` | `caveLevels` |
| --- | --- | --- | --- |
| tier 1 | 110 | 55–125 | [0, 1] |
| tier 2 | 130 | 75–150 | [1, 2] |
| tier 3 | 160 | 100–190 | [2, 3] |

Заміри A5 після виправлення маршрутів і сіди контрольних випадків наведено у [звіті калібрування](../audits/dungeon-will-calibration-2026-11-29.md).

Складність tier росте від кількості рівнів, загонів, охорони й замків, а не від довжини печери.

Конвеєр v2 бере звичайні загони з профілю. `bossSpot` задає іншу позицію для загону на рівні боса. Максимум один загін може мати `guardsChest`. Якщо його нема, скриня з'являється без охорони й не замикає спуск.
Для симуляції конкретного входу передай `entrance { surface, hex, campRoute { surfaceAccess, outsideWill } }`. `surfaceAccess` позначає гекс переходу на шляху до табору. `outsideWill` покриває шлях туди й назад за межами локального маршруту на цій поверхні.

### 3.2 Стан входу

```ts
DelveRecord {
  entranceId, profileId, profileVersion, contentVersion, seed,
  status: 'OPEN' | 'CLOSED', closedUntilDay?,
  levels: [{ index, kind: 'entry'|'cave'|'boss', mapId, recipeVersion }],
  generation?: { pipelineVersion, boards: { entry, cave, boss }, entryPuzzle?, entryQuestId? },
  currentLevel, bossDefeated,
}
```

- `CLOSED` і `currentDay ≥ closedUntilDay` → запис видаляється (`DELVE_FREED COOLDOWN`).
- При відкритті похід фіксує версію конвеєра, рецепти й параметри для всіх ролей та конфігурацію загадки входу. `mapId` призначається лише при першій побудові рівня.
- Уже збудований рівень завантажується зі свого документа. Старий похід без `generation` фіксує чинну конфігурацію при першій побудові ще незбудованого рівня. Нова поведінка генератора отримує нову версію конвеєра зі збереженням попередньої.

### 3.3 Переходи стану

| Подія | Похід | Відкат | Фаза |
| --- | --- | --- | --- |
| Вхід у `FREE` | створюється `OPEN`, кидок кількості рівнів, будується рівень 1 | — | D2 ✅ / рівні D3 |
| Вхід у `OPEN` | герой на збереженій позиції | — | D2 ✅ |
| Вхід у `CLOSED` | `DELVE_REJECTED` «Закрито до дня N» | — | D2 ✅ |
| Воля < рекомендованої | підтвердження, не заборона (R24) | — | D2 ✅ |
| `descent` (вниз) | будується наступний рівень; коштує Волю | — | D3 |
| Підйом / вихід через вхід рівня 1 | 0 Волі (R25); вихід видаляє похід | ні | D3 / D2 ✅ |
| Сувій поза боєм | `OPEN`; портал назад веде на збережену позицію | ні | D4 ✅ |
| Сувій у бою (втеча) | `CLOSED {FLEE}`, рівні видаляються | так | D4 ✅ |
| Смерть | `CLOSED {DEATH}`, рівні видаляються, герой → кемпінг | так | D2 ✅ |
| Бос переможений → будь-який вихід | `CLOSED {BOSS}`, рівні видаляються | так | D8 ✅ |
| Воля = 0 | нічого не закривається; кроки зусиллям (R23) | — | D2c ✅ |

### 3.4 Рівні

| Вид | Рецепт | Вміст |
| --- | --- | --- |
| `entry` | `delve-entry` (2–3 плями, без загонів) | загадка профілю від моменту `ENTER`; прихований `descent` |
| `cave` | `delve-cave` + `tier` і шанси профілю | загони, вартові, ≤ 1 скриня, `descent` замкнено за наявності охорони |
| `boss` | варіант `CAVE_MODEL`; бос `required` у `deep`, `tier + 1` лише для боса | прихований портал виходу |

На `secret-path` сервер фіксує маршрут від гекса прибуття до прихованого спуску й генерує числову послідовність із пулу профілю. Клієнт бачить числа на сусідніх відкритих гексах і позначені підказки на початку. Після хибного кроку можна повернутися до останнього правильного гекса. Останній правильний крок відкриває спуск. Вже відкриті походи зі старим квестом дочитуються у старому форматі.

### 3.5 Реєстр `EFFECTS`

Запис = `{ id, schema, run, tableRule }` + тест з id. `reveal-object`, `remove-object`, `clear-fog`, `start-battle`, `unlock`.
**Прихований об'єкт:** не малюється, не взаємодіє, гекс непрохідний, у проєкцію не потрапляє; перевірки досяжності вважають його відкритим.

### 3.6 Крок зусиллям

| Пункт | Правило |
| --- | --- |
| Коли | Воля = 0, герой поза кемпом, ціль — сусідній прохідний гекс (світ і похід) |
| Як | Приклад → правильна відповідь → крок за 0 Волі; хибна → кроку немає, новий приклад |
| Приклади | Генератор і складність Залу Знань (перевикористати) |
| Шлях | Один гекс за приклад; маршрут зупиняється, коли Воля стала 0 |
| Дії | `INSUFFICIENT_WILL` + «Потрібна Воля» |
| Безпека | Відповідь лише на сервері; клієнт бачить умову |
| День | Не рахується в 500 |
| Вартові, туман | Як звичайний крок |
| За столом | Картка з прикладом; інший гравець перевіряє |

Ризик зловживання — свідомий; «втома» — окрема правка після плейтесту.

---

## 4. Межі (чого не робимо)

- Не чіпаємо конвеєр дошок, форму печери, рух героя, правила бою, економіку Волі (крім лічильника дня, Q1).
- Не робимо Гайок, Святилище, префаб-кімнати й симулятор до D9.
- Не перебудовуємо відкритий похід після зміни контенту.
- Не запускаємо повну e2e-регресію. Лише конкретні spec-файли там, де фаза це вимагає.

---

## 5. Контракти

| ID | Контракт | Тест | Фаза |
| --- | --- | --- | --- |
| REQ-DELVE-001 | Профіль за Zod; `NOWHERE`, чужий моб без `allowForeign` і несумісний рецепт рівня → помилка | engine | ✅ D1, A1 |
| REQ-DELVE-002 | `tier`, рецепти й загони профілю доходять до `runBoardPipeline` | engine | ✅ D1, A3 |
| REQ-DELVE-003 | Два входи → два незалежні стани | engine + API | ✅ D2 |
| REQ-DELVE-004 | Кожен рядок §3.3 має тест | engine | ✅ D2–D8 |
| REQ-DELVE-005 | `CLOSED` відмовляє до `closedUntilDay`; потім `FREE` і новий сід | engine | ✅ D2 |
| REQ-DELVE-006 | Той самий `(seed, profile, version)` → ті самі рівні й кількість. Відкритий похід будує решту рівнів із зафіксованого плану | engine, 500 сидів | ✅ D2, D3, A2 |
| REQ-DELVE-007 | Кількість печер ∈ `caveLevels`; обидва краї трапляються | engine, 500 сидів | D3 |
| REQ-DELVE-008 | Reload на будь-якому рівні відновлює рівень і позицію | API + Playwright | ✅ D2 (рівень 1), D3 (рівень 2), A0 (крок перед reload) |
| REQ-DELVE-009 | Сувій поза боєм → та сама позиція; у бою → `CLOSED {FLEE}` | engine + API | ✅ D4 |
| REQ-DELVE-010 | Зона вартового не покриває гекси прибуття, підйому й `descent` | engine, 500 сидів на профіль і тип рівня | ✅ D5a |
| REQ-DELVE-011 | Крок у зону → бій з усіма загонами, чия зона покриває гекс | engine | ✅ D5a |
| REQ-DELVE-012 | Першу загадку розв’язано на тій самій мапі → `descent` видимий і досяжний | engine + API + Playwright | secret-path |
| REQ-DELVE-013 | ≤ 1 скриня; скриня з охороною не відкривається, поки охорона жива | engine | ✅ D7 |
| REQ-DELVE-014 | Ключ досяжний, не проходячи замкнений `descent` | engine, 500 сидів | ✅ D7 |
| REQ-DELVE-015 | Бос переможений → портал виходу видимий і досяжний | engine + Playwright | ✅ D8 |
| REQ-DELVE-016 | Кожен ефект має схему, `tableRule`, тест з id | engine | ✅ D6a |
| REQ-DELVE-017 | День закінчується після 500 Волі; `GAME_DAY_STARTED` | engine | ✅ D2 |
| REQ-DELVE-018 | Номінальна вартість походу ∈ `willTarget` | engine, 500 сидів на профіль і контрольні випадки A5 | ✅ D9a, A5 |
| REQ-DELVE-019 | Кемп → вхід → прибуття на рівень 1 → кемп ≤ 50 номінальної Волі для кожного входу. Діагностика D9: ≥ 80 % сидів — новачок також розв’язує загадку входу | engine | ✅ відступ D6b-1, діагностика D9a |
| REQ-DELVE-020 | Воля = 0 ніколи не закриває похід і не переносить героя; лише кроки зусиллям; дії → `INSUFFICIENT_WILL` | engine | ✅ D2, D2c |
| REQ-DELVE-021 | Підйом і вихід через вхід рівня 1 коштують 0 Волі; з будь-якого гексу будь-якого рівня існує шлях до виходу кроками (R25) | engine, 500 сидів | D3 |
| REQ-BOARD-008 (нове) | Кожен відрізок (прибуття → наступний `descent`, зі SCOUT+ATTACK загонів на маршруті й відкриттям скрині, якщо потрібен ключ) ≤ `recommendedCapacity` | engine, 500 сидів на профіль | ✅ D3, D7, A4 |

**Номінальна Воля** = вартість без знижок від речей і навичок. Контракти рахують лише її.

Для кожного допустимого гекса прибуття береться маршрут із найменшою кількістю кроків. При однаковій довжині обирається найменша сумарна ціна SCOUT + ATTACK, по одному разу за кожен загін. Якщо спуск замкнено, до відрізка входять підхід до скрині, її охорона, OPEN і продовження з гекса скрині.

---

## 6. Фази і статус

| Чат | Що | Шари | Статус |
| --- | --- | --- | --- |
| D0 | Зміцнення генератора дошок | engine | ✅ |
| D1 | Профілі входів, 3 входи, `tier` → конвеєр | engine + content | ✅ |
| D2a | `DelveRecord`, день = 500 Волі, стеля 500 | engine | ✅ |
| D2b | Сервер, веб, міграція, без виснаження | API + web | ✅ |
| H1 | Прибирання контексту + переносимість: AGENTS.md, симлінк скілів, хуки, журнал в окремий файл | docs | ✅ |
| D2c-1 | Крок зусиллям: рушій + сервер | engine + API | ✅ |
| D2c-2 | Крок зусиллям: веб + e2e; перевірка 4 старих spec-ів | web + e2e | ✅ |
| D3a | Рівні, `descent`, відступ 0 Волі, нове REQ-BOARD-008 | engine + API | ✅ |
| D3b | Рівні у вебі + e2e | web + e2e | ✅ |
| D4 | Сувій у поході, втеча | engine + API + мінімум web | ✅ |
| D5a | Зони вартових, один бій для кількох загонів | engine | ✅ |
| D5b | Показ зон | render | ✅ |
| D6a | Реєстр `EFFECTS`, приховані об'єкти | engine | ✅ |
| D6b-1 | Квест входу на рівні 1 | engine + API | Сумісність зі старими збереженнями |
| D6b-2 | Квест входу у вебі + e2e | web + e2e | Замінено на `secret-path` |
| D7 | Скриня, охорона, ключ | engine + content | ✅ |
| D8 | Рівень боса, портал виходу | engine + content | ✅ |
| D9a | Симулятор (скрипт), калібрування порогів, REQ-018/019 | engine | Пороги A5 потребують калібрування після заміни квесту |
| D9b | Вкладка «Походи» в dev-панелі | web | ✅ |
| A6a | Серверний слід побудови за `mapId`, причини відхилень і сталі ідентифікатори потоків у конвеєрі v3 | engine + API | ✅ |
| A6b | Окремі режими синтетичного прев’ю та серверної діагностики в dev-панелі, перевірка браузером і production-збіркою | web + e2e | ✅ |
| secret-path | Загадка за профілем на самій першій мапі та відповідні браузерні сценарії | engine + API + web + e2e | Реалізовано |

Порядок: H1 → D2c-1 → D2c-2 → D3a → D3b → D4 → D5a → D5b → D6a → D6b-1 → D6b-2 → D7 → D8 → D9a → D9b.
Коміт — після кожного завершеного кроку, де гра цілісна (після D2c-2, D3b, D4, D5b, D6b-2, D7, D8, D9b).

### A6. Відтворення і діагностика

- Конвеєр v3 підтримує `streamId` у повторюваних деталях. Ім’я потоку включає стадію, вид деталі та її ідентифікатор. Для деталей без ідентифікатора діють історичні мітки. Збережений похід далі використовує закріплену версію конвеєра.
- Сервер зберігає SHA-256 початкової побудови до змін світу, версії рецепта й конвеєра та впорядкований список спроб із результатом резервної побудови. Загальнодоступна проєкція світу вилучає цей запис.
- `GET /player/dev/board-diagnostics/:mapId` доступний поза production з `HEXOFLAT_DEV_BOARD_DIAGNOSTICS=1` і JWT власника. Сервер читає лише індексовану дошку активної експедиції. Повертає `AVAILABLE` з хешем і кодами відхилень або `UNAVAILABLE` для збереженої дошки без сліду. Сіди, приховані об’єкти й текстові подробиці відхилень залишаються на сервері.
- У dev-панелі `VITE_DEV_BOARD_PANEL=true` відкриває окремі вкладки. «Синтетичне прев’ю» локально будує чернетку рецепта зі своїм сідом. «Серверна діагностика» читає слід активної дошки за `mapId`. Chromium звіряє хеш із API до й після нового прев’ю та перезавантаження сторінки.

---

## 7. Як працювати з цим планом (для будь-якого ІІ-агента)

Цей розділ робить план незалежним від інструмента. Агент, що не є Claude Code, виконує ті самі правила.

### 7.1 Ролі
- **Олег** — власник рішень і комітів. Створює гілку. Відповідає на питання.
- **Архітектор** (чат-планувальник) — пише промпти фаз, вирішує технічні питання, оновлює план.
- **Виконавець** (Claude Code або інший агент) — виконує одну фазу за промптом, звітує, зупиняється.

### 7.2 Інваріанти
- Не створювати гілок. Не робити `git commit`. Read-only git: `git --no-optional-locks ...`.
- Правила гри — лише в `packages/engine` (чистий TS, без Vue, браузера, NestJS, БД). Сервер рахує; web надсилає команди й малює проєкцію.
- Зміни стану — лише через валідовані команди, що дають доменні події. Випадковість — лише сідований RNG.
- Приховані дані сервера (сід, секрет, відповіді прикладів) не йдуть на клієнт.
- `CONTENT_VERSION` не бампати без дозволу Олега.
- UI-текст — лише через i18n (`uk`, `en`). Селектори — лише в Components (`src/components/*.component.ts`, ESLint); spec-и працюють через Feature-шар.
- Кожна механіка має `tableRule` — одне речення, як грати за столом.
- Зміна наявної поведінки починається з характеризаційних тестів.
- Пороги lint/coverage не піднімати.

### 7.3 Скіли
Скіли лежать у `.claude/skills/<name>/SKILL.md`. Агент без механізму скілів читає потрібний файл напряму, лише коли промпт його називає.

| Скіл | Коли |
| --- | --- |
| `hexoflat-engine` | будь-яка зміна в `packages/engine` |
| `hexoflat-web-state` | стори, composables, сервіси web |
| `hexoflat-render` | шари PixiJS |
| `hexoflat-e2e` | Playwright |
| `hexoflat-phase` | лише якщо фаза міняє наявну поведінку й промпт його називає |

### 7.4 Команди
- `pnpm lint`, `pnpm typecheck`, `pnpm test` — з кореня.
- Тести рушія вибірково: `cd packages/engine && pnpm exec vitest run <path>`.
- Повільні e2e: `E2E_INCLUDE_SLOW=1 sh scripts/pre-push-e2e.sh <spec>`.

### 7.5 Найменування тестів
- Контракт: назва тесту містить id (`REQ-DELVE-007`, `REQ-BOARD-008`).
- Деталь конвеєра чи ефект: назва містить `STAGE:id` або id ефекту.

### 7.6 Економія токенів
1. CLAUDE.md: завершена фаза = один рядок.
2. Журнал — окремий файл; читати лише 2 останні записи.
3. Фази з вебом — два чати (engine + API, потім web + e2e).
4. Лише названі скіли.
5. Читати розділи плану за номером, код — через grep і діапазони рядків. Features/Page Objects — лише названі файли.
6. Звіт — таблиця «зроблено / тести / питання» + рядок журналу.

### 7.7 Звіт і журнал
- Рядок журналу: `| дата | фаза | результат ≤ 2 речення | відхилення | борги |`, новий зверху.
- Питання до Олега — одним списком наприкінці звіту. Технічні дрібниці виконавець вирішує сам і пише в журнал.

### 7.8 Коли зупинятися
- Конфлікт між промптом і кодом або планом.
- Потрібен `CONTENT_VERSION` або зміна правила гри поза фазою.
- Тест знаходить справжню помилку поза фазою: звіт із сідом і `file:line`.

### 7.9 Інший агент (Codex, Cursor, Gemini CLI тощо)

| Що | Claude Code | Інший агент | Що зробити (H1) |
| --- | --- | --- | --- |
| Постійні інструкції | `CLAUDE.md` | `AGENTS.md` (кореневий стандарт) | Спільні правила живуть в `AGENTS.md`; `CLAUDE.md` імпортує його через `@AGENTS.md` і містить лише специфіку Claude Code |
| Скіли | `.claude/skills/<name>/SKILL.md` | Codex: `.agents/skills/<name>/SKILL.md` | Симлінк `.agents/skills` → `.claude/skills` (формат SKILL.md сумісний). Агент без скілів читає файл напряму |
| «Load skills: X» у промпті | завантажує скіл | прочитати `.agents/skills/X/SKILL.md` (або `.claude/skills/X/SKILL.md`) | правило в `AGENTS.md` |
| Хуки Claude Code (`.claude/settings*.json`) | працюють автоматично | не працюють | H1 перелічує хуки; кожну перевірку, яку вони роблять, агент запускає вручну перед звітом (список — в `AGENTS.md`) |
| Коміти | Олег | Олег | Codex — лише локальний CLI у робочій копії Олега, режим з підтвердженням; **не** хмарні задачі (вони роблять коміти й PR) |
| Мережа, БД, dev-сервер | локально | локально | агент працює на машині Олега: потрібні pnpm, Postgres, Playwright-браузери |
| Мова звіту | українська | українська | рядок у промпті вже є |

**Перевірка готовності:** будь-який агент у новій сесії має без підказок відповісти: гілка, заборона комітів, де план, де журнал, як завантажити скіл, які команди перевірки. H1 закінчується саме цією перевіркою.

---

## 8. Відкриті питання

| # | Питання | Стан |
| --- | --- | --- |
| W4 | Нижня межа знижок від речей (мінімальна ціна дії) | Поза генератором; вирішити до фічі речей зі знижками |
| — | «Втома» для кроку зусиллям | Після плейтесту D2c |

Закриті (історія в журналі): Q1, Q2, Q3 (серця зберігаються після втечі), W2, W3, W5, W6 (замінено R23).

---

## 9. Промпти фаз (лише незавершені)

### D3a — Рівні: рушій і сервер

```text
Phase D3a (engine + API) - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-engine.
Read only: plan §1 R1, R16, R25, §2, §3.2-§3.4, §5 (004, 006, 007, 008, 021, REQ-BOARD-008 new), §7.2; the 2 newest journal rows.
Starting points: delves/delve-record.ts, content/boards/models/cave.ts, boards/pipeline/pieces (entry, exits), boards/will-budget.test.ts, world/travel.ts.

Goal: a delve has levels entry -> 0..N cave -> boss, connected by descent; retreat is free.

Do:
1. On DELVE_OPENED roll the cave count in profile.caveLevels with the delve seed; levels = [entry, cave x n, boss]. Build a level lazily on first arrival (DELVE_LEVEL_BUILT); store its mapId in levels[] and srv-index.
2. Recipe delve-entry: 2-3 blobs, no squads, no chest; descent placed hidden-capable. Until D6 the descent is visible: no code comment; a journal note + a test titled "entry-level descent is visible until D6 hides it".
3. Boss recipe: CAVE_MODEL variant; profile.boss squad required in deep; tier + 1 for the boss only; exit portal object placed for D8 (inactive until D8).
4. GATES piece descent: object kind DELVE_DESCENT, placeholder sprite key, action ENTER with the normal portal Will cost. Arrival on a free hex next to the level's entry point; remembered position per level wins.
5. R25: the level's entry point leads up to the previous level for 0 Will; on level 1 it is LEAVE_DELVE (0 Will). These are allowed at 0 Will.
6. Closing a delve deletes all its levels.
7. Redefine REQ-BOARD-008: every leg (arrival -> next descent, incl. SCOUT+ATTACK of squads on the shortest route) <= profile.recommendedCapacity, 500 seeds per profile. Fix data, not the rule.
8. Tests: REQ-DELVE-006 (all levels), 007, 008 (API, level 2 reload), 021, REQ-BOARD-* for the new recipes (500 seeds).

Do not: web, e2e, quest logic, watchers, chests, boss reveal, flee.
Acceptance: tests above green; pnpm lint, typecheck, test green.
Report: table done | tests | questions; journal row (recipe ids, sprite keys for Oleh). Stop.
```

### D3b — Рівні: веб і e2e

```text
Phase D3b (web + e2e) - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-web-state, hexoflat-e2e.
Read only: plan §3.3, §3.4; the newest journal row.

Goal: the player sees and uses levels in the browser.

Do:
1. Web (i18n uk, en): level indicator "Рівень {n} з {total}" / "Level {n} of {total}"; descent and the way up are interactable like the cave entrance; the way up shows "Безкоштовно" / "Free".
2. Extend e2e/slow/board/delve.spec.ts: descend to level 2, reload -> still on level 2; go up -> level 1; leave -> entrance FREE. Run only this spec.

Do not: engine, API, other specs.
Acceptance: the spec green; pnpm lint, typecheck, web test green.
Report: table; journal row. Stop.
```

### D4 — Сувій у поході і втеча

```text
Phase D4 - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-engine.
Read only: plan §1 R10, R12, R21, §3.3 (scroll rows), §5 REQ-DELVE-009, §8 Q3; the newest journal row.
Starting points: portal/portal-rules.ts:56,64,66,93, portal/apply-portal.ts:60-112, world/portal-world.ts:87.

Goal: the scroll keeps an open delve and returns the hero to the same spot; in battle it is a flee that closes the delve.

Do:
1. Characterization tests for current scroll rules in cave, battle, camp.
2. Scroll outside battle in a delve: hero -> camp; delve stays OPEN; the camp portal leads back to the saved level and hex. Remove the "replace cave on portal exit" path.
3. Scroll in a battle that started in a delve: allowed; battle ends FLEE (no graves, no loot); DELVE_CLOSED {FLEE}; hero -> camp; hearts unchanged (Q3).
4. Battle outside a delve: scroll still refused.
5. Web (i18n uk, en), minimal: confirm before a flee "Втеча закриє підземелля до дня {n}" / "Fleeing closes the dungeon until day {n}".

Do not: Will costs, Path skill, other §3.3 rows, battle rules.
Acceptance: REQ-DELVE-009 + scroll rows of REQ-DELVE-004 green; pnpm lint, typecheck, test green.
Report: table; journal row. Stop.
```

### D5a — Вартові: рушій

```text
Phase D5a (engine) - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-engine.
Read only: plan §1 R7, §5 (010, 011, REQ-BOARD-008), §7.2; the newest journal row.
Starting points: squads/apply-squad.ts:80,85, hero-movement/apply-move-hero.ts:38, squads/squad-actions.ts:55,62, squads/squad-battle.ts:81,148, content/creatures.content.ts (visionRange).

Goal: squads in a delve have a vision zone; a step into any zone starts one battle with every squad whose zone covers that hex.

Do:
1. Characterization tests: current archer-watch ambush and single-squad engagement.
2. Zone radius = max visionRange of the squad's creatures (hex distance); works through fog. tableRule: "When you step within N hexes of a squad token, stop and fight every squad whose zone covers your hex."
3. The step into a zone hex is the last step (normal or Effort step); one engagement with squadIds[] (replace the single squadId). The battle map gets all squads' creatures; graves and token removal for all.
4. CHECKS piece zones-clear: no zone covers a level's arrival hex, its way-up hex or the descent hex; add to cave and boss recipes. REQ-DELVE-010, 500 seeds per profile.
5. Data: cave squads get creatures with visionRange >= 1. REQ-BOARD-008 stays green.

Do not: render, chest guards, battle rules, Will costs.
Acceptance: REQ-DELVE-010, 011 green; REQ-BOARD-* green; pnpm lint, typecheck, test green.
Report: table; journal row (zone radius per squad). Stop.
```

### D5b — Вартові: показ зон

```text
Phase D5b (render) - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-render.
Read only: plan §1 R7; the newest journal row (zone data shape).

Goal: the player sees the zone of a revealed squad token.

Do:
1. A soft tint on the zone hexes of every revealed squad token (hidden tokens show nothing). Reuse the existing overlay/tint layer pattern; no new art.
2. The zone redraws when a token is revealed or removed.
3. Web Vitest for the layer data mapping.

Do not: engine, API, e2e.
Acceptance: tests green; pnpm lint, typecheck, web test green; manual step for Oleh: open a cave, reveal a token, see the tint.
Report: table; journal row. Stop.
```

### D6a — Реєстр ефектів

```text
Phase D6a (engine) - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-engine.
Read only: plan §3.5, §5 REQ-DELVE-016, §7.2; the newest journal row.

Goal: a registry of board effects that any trigger can run.

Do:
1. effects/registry.ts: { id, schema, run, tableRule } for reveal-object, remove-object, clear-fog, start-battle, unlock; run is pure and emits EFFECT_APPLIED {effectId, target}.
2. Hidden objects per plan §3.5 (additive in tile model and save; not in the projection).
3. Internal command APPLY_EFFECTS {effects[]} (not callable by the client).
4. Switch the entry-level descent from visible to hidden; change the D3a test "entry-level descent is visible until D6 hides it".
5. REQ-DELVE-016 registry test; one test per effect.

Do not: quest wiring, chests, boss, web.
Acceptance: tests green; pnpm lint, typecheck, test green.
Report: table; journal row. Stop.
```

### D6b-1 — Квест входу: рушій і сервер

Історична фаза. Для нових походів діє §3.4.

```text
Phase D6b-1 (engine + API) - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-engine.
Read only: plan §1 R2, §3.4 (entry), §5 (012, 019), §7.2; the 2 newest journal rows.
Starting points: quests/seeker-actions.ts:180-198, quests/seeker-commands.ts, quests/cloned-field.ts:38, quests/resolve-seeker-path.ts:17,50-58, apps/api/src/world/world.service.ts:299.

Goal: the entry level holds a quest from profile.entryQuests; completing it runs its effects and reveals the descent.

Do:
1. Characterization tests: seeker quest start, QUEST_COMPLETED, QUEST_FAILED.
2. Entry quest content (Zod): { questId, effectsOnComplete: Effect[], effectsOnFail?: Effect[] }; default effectsOnComplete = [reveal-object: descent].
3. delve-entry places a quest object (placeholder sprite).
4. Interacting starts the seeker quest on a clone of the entry level (cloned-field.ts). QUEST_COMPLETED -> hero back on the entry level -> APPLY_EFFECTS. QUEST_FAILED -> quest object stays; retry costs normal Will.
5. A quest may carry start-battle (R2).
6. REQ-DELVE-012; REQ-DELVE-019 hard part (camp -> entrance -> level-1 arrival -> camp <= 50 nominal Will, every entrance).

Do not: web, seeker quest rules, quest board.
Acceptance: tests green; seeker characterization green; pnpm lint, typecheck, test green.
Report: table; journal row. Stop.
```

### D6b-2 — Квест входу: веб і e2e

Історична фаза. Поточні сценарії перевіряють загадку на першій мапі.

```text
Phase D6b-2 (web + e2e) - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-web-state, hexoflat-e2e.
Read only: plan §3.4 (entry); the newest journal row.

Goal: the player starts the entry quest in a delve and sees the descent appear.

Do:
1. Web: the quest object opens the existing seeker quest UI; after completion the view returns to the entry level; the descent appears with a short reveal animation (reuse an existing one).
2. Extend e2e/slow/board/delve.spec.ts: solve the entry quest via the test hook -> descent visible. Run only this spec.

Do not: engine, API, other specs.
Acceptance: spec green; pnpm lint, typecheck, web test green.
Report: table; journal row. Stop.
```

### D7 — Скриня, охорона, ключ

```text
Phase D7 (engine + content) - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-engine.
Read only: plan §1 R9, §3.1, §5 (013, 014, REQ-BOARD-008), §7.2; the newest journal row.
Starting points: chests/create-chest-containers.ts:10, content/constructions.content.ts:227, CAVE_MODEL objects.

Goal: a cave level has at most one chest, sometimes guarded; a guarded chest may hold the key to a locked descent.

Do:
1. Delve cave levels: treasure rule count 1 with chance profile.chestChance (other boards unchanged).
2. Guarded chest (guardedChestChance): a squad next to the chest, link guards: <chestId>. OPEN with living guards -> start-battle with all guards; after victory OPEN works.
3. When a level has a guarded chest: descent spawns locked; the chest holds a delve-bound KEY; using it on the descent runs unlock; the key vanishes when the delve closes.
4. tableRule for guards and key.
5. REQ-DELVE-013; REQ-DELVE-014 (500 seeds); REQ-BOARD-008 and REQ-DELVE-010 stay green.

Do not: loot tables, loot generator, battle rules, web beyond i18n strings for the key.
Acceptance: tests green; pnpm lint, typecheck, test green.
Report: table; journal row. Stop.
```

### D8 — Рівень боса

```text
Phase D8 (engine + content) - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-engine.
Read only: plan §1 R10, R13, §3.3 (boss row), §3.4 (boss), §5 (004, 015); the newest journal row.
Starting points: content/loot-tables.content.ts:82-89, battle/collect.ts, squads/squad-battle.ts:193.

Goal: defeating the boss reveals the exit portal; any exit after that closes the delve.

Do:
1. Victory over profile.boss: bossDefeated = true; APPLY_EFFECTS reveal-object on the exit portal.
2. Exit portal ENTER -> hero on the main map next to the entrance; DELVE_CLOSED {BOSS}.
3. Any other exit after bossDefeated (scroll, way up to level 1 and out) closes with BOSS.
4. Boss loot: existing boss table, unchanged.
5. REQ-DELVE-015; all rows of REQ-DELVE-004 green.
6. i18n for the portal reveal and the closed reason; extend delve.spec.ts only if a test hook can win the boss battle, else report why.

Do not: loot tables, battle rules.
Acceptance: tests green; pnpm lint, typecheck, test green.
Report: table; journal row. Stop.
```

### D9a — Симулятор і калібрування

```text
Phase D9a (engine) - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-engine.
Read only: plan §3.1, §5 (018, 019, REQ-BOARD-008); the newest journal row.

Goal: Oleh sees statistics of 500 delves per profile and the draft thresholds are calibrated.

Do:
1. delves/simulate-delves.ts (pure): per profile and N seeds build all levels; measure level count distribution, squads per level, guarded chest share, key share, legs arrival->descent (steps, nominal Will incl. SCOUT+ATTACK), total nominal Will entry->boss, base-hero share that can finish the entry quest and return, attempts and fallbacks.
2. pnpm script in the engine package prints a table per profile (no files written).
3. Propose calibrated recommendedCapacity / willTarget per profile from the data; do NOT change profiles; put the proposal in the report for Oleh.
4. REQ-DELVE-018 test against the current profile values, marked skipped with reason until Oleh approves the calibration; REQ-DELVE-019 diagnostic (>= 80%) as a reported number.
5. Determinism test for the simulator.

Do not: generation, profiles, web.
Acceptance: script < 30 s for 3 profiles; tests green; pnpm lint, typecheck, test green.
Report: the tables; calibration proposal; journal row. Stop.
```

### D9b — Вкладка «Походи»

```text
Phase D9b (web) - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-web-state.
Read only: the newest journal row (simulator API).

Goal: the dev panel shows the simulator table for the current entrance profile.

Do:
1. Dev panel tab "Походи": profile selector, seed count (100/500), table from simulate-delves; DEV only (import.meta.env.DEV + async component).
2. Verify the production build has no panel code.

Do not: engine, API, e2e.
Acceptance: pnpm lint, typecheck, web test green; prod build clean.
Report: table; journal row. Stop.
```

---

## 10. Журнал прогресу

Журнал винесено в [DUNGEON-GENERATOR-JOURNAL.md](./DUNGEON-GENERATOR-JOURNAL.md); новий рядок додавати зверху.

<!-- prettier-ignore-end -->
