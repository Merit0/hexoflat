# Path of Will — Генератор підземель: план (D0–D9)

**Гілка:** `dungeons-generator-implementation` (Олег уже створив). Жодна фаза не створює гілок і не робить `git commit`.
**Одна фаза = один чат Claude Code** з промптом із §9.
**Спирається на:** `docs/BOARD-GENERATOR-PLAN.md` (V0–V7), звіт розвідки R0 (25.11.2026), брейншторм (редакція 8).
**Як покласти в репозиторій:** Олег зберігає цей файл як `docs/architecture/DUNGEON-GENERATOR-PLAN.md` перед фазою D0.

---

## 0. Суть на одній сторінці

1. **Генератор дошок пройшов аудит.** Конвеєр, реєстри й `CAVE_MODEL` працюють. Дошка печери схожа на дошку: у середньому 4.2 прохідних сусіди, лише 7 % гексів мають ≤ 2 сусідів, тестів 358 зелених. Генератор лишаємо і лише доробляємо: тести, дрібні борги, параметри.
2. **Нове — це Похід (`Delve`).** Похід — це стан одного входу: рівні, позиція героя, статус. Дошки рівнів будує наявний конвеєр.
3. **Стан належить входу, а не героєві.** Вхід проходить стани: `FREE` → `OPEN` → `CLOSED до дня N` → `FREE`. Ліміту відкритих походів немає, кількість обмежує Воля.
4. **Похід = рівні:** рівень загадки входу → 0–1 рівнів печери → рівень боса. Кількість рівнів визначає кидок сіду в межах профілю входу.
5. **Один механізм «тригер → ефект»** обслуговує квест входу, ключ, скриню з охороною й портал після боса.
6. **Відкат вимірюється ігровими днями.** Ігровий день закінчується, коли герой витратив 500 Волі.

---

## 1. Рішення Олега (24–25.11.2026)

| #   | Рішення                                                                                                                                                                                                                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Похід має 3 рівні за замовчуванням: загадка входу, печера, печера з босом. Кількість рівнів випадкова: деякі походи після загадки одразу ведуть до боса.                                                                                                    |
| R2  | Перший рівень — завжди загадка або квест входу. Поки без ворогів. Квест входу може сам запустити бій.                                                                                                                                                       |
| R3  | Герой заходить лише з головної карти виміру. Вхід — об'єкт: двері, діра, дупло.                                                                                                                                                                             |
| R4  | Зараз один тип походу — печера. На `silesia` кілька входів, кожен зі своїми ворогами й босом.                                                                                                                                                               |
| R5  | Підземелля належать лише до Underworld. Earth = **Гайок / Grove**, Heaven = **Святилище / Sanctum** — це пізніше. Nowhere не має ні карт, ні походів.                                                                                                       |
| R6  | Рівень походу задає вхід. Вкладені рівні не ростуть або ростуть мало.                                                                                                                                                                                       |
| R7  | Жетони не рухаються. Жетон-вартовий має зону видимості: герой входить у зону → бій починається автоматично. Кілька активованих вартових зливаються в **один бій**.                                                                                          |
| R8  | Туман працює як на всіх картах: радіус відкриття, речі можуть його збільшувати. Не по регіонах.                                                                                                                                                             |
| R9  | Ключ і двері — так. Скриня може мати охорону: щоб її відкрити, герой мусить перемогти всіх охоронців. На рівні максимум одна скриня.                                                                                                                        |
| R10 | Вихід: назад через вхід, або через портал після боса. Сувій повернення працює завжди, **якщо герой відкрив навичку в Path і має сувій**. Смерть → кемпінг.                                                                                                  |
| R11 | Воля платна. Відпочинок — лише біля вогнища в кемпінгу.                                                                                                                                                                                                     |
| R12 | Вихід через вхід → похід видаляється. Телепорт поза боєм → похід лишається `OPEN`, і герой повертається в те саме місце. Телепорт у бою = **втеча** → похід закривається.                                                                                   |
| R13 | Смерть, виснаження, втеча й перемога над босом → `CLOSED` на 1 ігровий день. Потім вхід генерує новий похід.                                                                                                                                                |
| R14 | Ігровий день = 500 витраченої Волі.                                                                                                                                                                                                                         |
| R15 | Ліміту відкритих походів немає. Кількість обмежує Воля.                                                                                                                                                                                                     |
| R16 | Перехід між рівнями — об'єкт `descent`. Він схожий на вхід у печеру, але має інший спрайт. Квест на переході трапляється рідко й залежить від сценарію.                                                                                                     |
| R17 | Генератор сам не ставить мобів чужого виміру. Творець може дозволити їх явно.                                                                                                                                                                               |
| R18 | Втрати при смерті не належать до генератора. Зараз інвентар і Воля лишаються.                                                                                                                                                                               |
| R19 | Бюджет Волі — **міра складності, а не гарантія**. Суть гри — прогрес: герой росте (Path, речі, квести), щоб проходити дорожчі підземелля. Похід може коштувати більше за запас героя; герой виходить сувоєм і повертається.                                 |
| R20 | Максимальний запас Волі героя = **500** (поки що; стелю вводить D2a). Другий шлях прогресу — речі, що знижують вартість кроку й взаємодії у світі та в бою.                                                                                                 |
| R22 | **Підземелля — про думати, а не про легко.** Спершу герой досліджує світ. Він може спробувати підземелля, програти, зрозуміти, чого бракує, піти вдосконалюватися і повернутися. Поразка — частина навчання, а не помилка дизайну.                          |
| R21 | Телепорт (сувій повернення) уже працює. Це навичка, яку герой відкриває в Path; використання коштує Волі. Ціна й навичка не змінюються. Правила порталу змінює D4 (двосторонній портал із походу; сувій у бою = втеча). Герой-новачок телепорта **не має**. |

---

## 2. Звіт R0 → що робити

| Знахідка R0                                                                                  | Рішення                                                                                | Фаза |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---- |
| V1 partial: немає реєстру `WHERE`, `TERRAIN` без `tableRule`                                 | `WHERE` лишається закритим Zod-об'єктом, план оновлюємо. `TERRAIN` отримує `tableRule` | D0   |
| REQ-002/004/005/011 неповні, REQ-003 без id                                                  | Доповнити тести                                                                        | D0   |
| 10 деталей без тесту з їхнім id                                                              | Додати тести                                                                           | D0   |
| `REQ-008` не враховує ATTACK і SCOUT                                                         | Додати їх до бюджету                                                                   | D0   |
| План розходиться з кодом (shore, portal, area, stepCost, V7 DONE)                            | Синхронізувати план                                                                    | D0   |
| Мертвий код: `DungeonBoardDescriptor`, `boardSeed`, `GENERATION_VERSION`                     | Видалити, якщо `grep` не знаходить продакшн-читачів                                    | D0   |
| Несідований `Math.random` у фоні тайла                                                       | Сідувати від координат тайла                                                           | D0   |
| `params` не передаються, `tier` завжди 1                                                     | Передавати `tier` з профілю входу                                                      | D1   |
| Брами вписані в код                                                                          | Не чіпаємо (окремий борг поза планом)                                                  | —    |
| Одна печера на героя (індекс за `LocationKey`)                                               | Стан на кожен вхід                                                                     | D2   |
| Печера створюється вже під час виходу                                                        | Створювати під час входу                                                               | D2   |
| Запечатування 60 с не працює                                                                 | Видалити, його замінює `CLOSED`                                                        | D2   |
| `recipe.version` не порівнюється                                                             | Відкритий похід не перебудовується; новий бере поточну версію                          | D2   |
| Лічильник дня: UTC-північ / 150 Волі / 5 квестів / 3 печери                                  | Див. питання Q1 (§8)                                                                   | D2   |
| `deeper`/`depth` not found                                                                   | Рівні походу + `descent`                                                               | D3   |
| Портал із DUNGEON односторонній; вихід порталом замінює печеру                               | Двосторонній, похід лишається `OPEN`                                                   | D4   |
| Flee not found; сувій у бою відмовляє                                                        | Сувій у бою = втеча → `CLOSED`                                                         | D4   |
| `visionRange` ніхто не читає; watcher лише `archer-watch`                                    | `visionRange` = зона вартового; вартові в печері                                       | D5   |
| 1 токен → 1 бій                                                                              | Engagement має список `squadIds`                                                       | D5   |
| Квест працює лише як окремий захід на клонованому полі; «завершення → зміна дошки» not found | Квест входу на рівні 1 + реєстр `EFFECTS`                                              | D6   |
| Скриня ролиться під час створення світу; засідка хибної скрині — stub                        | Скриня ≤ 1 на рівень, охорона, ключ                                                    | D7   |
| Лут боса є (монети, унікал 5 %, alien)                                                       | Рівень боса + портал виходу                                                            | D8   |

**Поправка до брейншторму:** сервер уже зберігає повний документ світу на кожну дошку (`srv-world:<mapId>`). Тому похід зберігає повні документи своїх рівнів, а не «сід + зміни». Для одного гравця розмір не важливий.

---

## 3. Модель Походу

### 3.1 Профіль входу (контент, Zod, версіонований)

```ts
DelveProfile {
  id: 'silesia-cave-north',
  version: 1,
  dimension: 'UNDERWORLD',          // NOWHERE → помилка лінтера
  kind: 'dungeon',                  // згодом 'grove' | 'sanctum'
  tier: 1,                          // R6
  caveLevels: [0, 1],               // печер без боса між загадкою і босом (R1)
  caveRecipe: 'cave',               // рецепт рівня печери
  squads: ['skeleton-pack', ...],   // пул загонів рівня печери
  boss: { squad: 'bone-court' },    // загін боса
  entryQuests: ['seeker-1', ...],   // пул квестів рівня 1 (R2); ids наявних seeker-квестів
  transitionQuestChance: '1/12',    // R16
  chestChance: '1/2',               // ≤1 скриня на рівень (R9)
  guardedChestChance: '1/3',
  cooldownDays: 1,                  // R13
  recommendedCapacity: 100,         // R19: запас, з яким вхід розумно проходити; показується біля входу
  willTarget: [100, 160],           // R19: сумарна вартість походу (номінальна Воля)
  allowForeign: [],                 // явний дозвіл чужих мобів (R17)
}
```

Об'єкт входу на головній карті має поле `delveProfileId`. Кілька входів на `silesia` = кілька профілів (R4).

### 3.2 Стан входу (на героя)

```ts
DelveRecord {
  entranceId, profileId, profileVersion, contentVersion,
  seed,                                  // derive(heroId, entranceId, openCounter)
  status: 'OPEN' | 'CLOSED',
  closedUntilDay?: number,               // дня №
  levels: [{ index, kind: 'entry'|'cave'|'boss', mapId, recipeVersion }],
  currentLevel, bossDefeated: boolean,
}
```

- Немає запису → `FREE`.
- `CLOSED` і `currentDay ≥ closedUntilDay` → запис видаляється → `FREE`.
- `mapId` рівня = `delve:<entranceId>:<index>`. Нинішній `LocationKey` `cave` лишається **видом** дошки, а не ключем стану.

### 3.3 Переходи стану

| Подія                             | Похід                                                              | Відкат |
| --------------------------------- | ------------------------------------------------------------------ | ------ |
| Вхід у `FREE` вхід                | створюється `OPEN`; кількість рівнів кидає сід; будується рівень 1 | —      |
| Вхід у `OPEN` вхід                | герой з'являється на збереженій позиції                            | —      |
| Вхід у `CLOSED` вхід              | відмова + повідомлення «Закрито до дня N»                          | —      |
| `descent`                         | будується наступний рівень (якщо ще не збудований)                 | —      |
| Вихід через вхід (рівень 1)       | видаляється                                                        | ні     |
| Сувій поза боєм                   | `OPEN`; портал назад веде на збережену позицію                     | ні     |
| Сувій у бою (втеча)               | `CLOSED`; усі рівні видаляються                                    | так    |
| Смерть                            | `CLOSED`; усі рівні видаляються; герой → кемпінг                   | так    |
| Виснаження (Воля = 0)             | `CLOSED {EXHAUSTED}`; усі рівні видаляються; герой → кемпінг       | так    |
| Бос переможений → будь-який вихід | `CLOSED`; усі рівні видаляються                                    | так    |

Усі зміни стану йдуть через команди engine і доменні події (`DELVE_OPENED`, `DELVE_LEVEL_BUILT`, `DELVE_CLOSED { reason }`, `DELVE_FREED`).

### 3.4 Рівні

| Вид     | Рецепт                                         | Вміст                                                    |
| ------- | ---------------------------------------------- | -------------------------------------------------------- |
| `entry` | рецепт `delve-entry` (мала печера без загонів) | об'єкт квесту входу; прихований `descent`                |
| `cave`  | `CAVE_MODEL` + `tier`                          | загони з профілю, вартові, ≤ 1 скриня, `descent`         |
| `boss`  | `CAVE_MODEL` + `tier + 1` для боса             | загін боса `required` у `deep`; прихований портал виходу |

### 3.5 Реєстр `EFFECTS` (тригер → ефект)

Ефект — деталь із реєстру, як деталі конвеєра: Zod-схема + чиста функція + `tableRule` + тест.

| Ефект           | Що робить                                  | Хто викликає             |
| --------------- | ------------------------------------------ | ------------------------ |
| `reveal-object` | прихований об'єкт стає видимим і доступним | квест входу, бос         |
| `remove-object` | прибирає об'єкт (камінь)                   | квест                    |
| `clear-fog`     | розкриває гекс                             | квест                    |
| `start-battle`  | починає бій з загонами                     | квест, скриня з охороною |
| `unlock`        | двері / `descent` стають прохідними        | ключ                     |

---

## 4. Межі (чого не робимо)

- Не чіпаємо конвеєр дошок, форму печери, рух героя, правила бою, економіку Волі (крім лічильника дня, Q1).
- Не робимо Гайок, Святилище, префаб-кімнати й симулятор до D9.
- Не перебудовуємо відкритий похід після зміни контенту.
- Не запускаємо повну e2e-регресію. Лише конкретні spec-файли там, де фаза це вимагає.

---

## 5. Контракти (REQ-DELVE)

| ID                                    | Контракт                                                                                                                                    | Рівень тесту                        |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| REQ-DELVE-001                         | Профіль валідний за Zod; `NOWHERE` → помилка; моб чужого виміру без `allowForeign` → помилка                                                | engine Vitest                       |
| REQ-DELVE-002                         | `tier` профілю доходить до `runBoardPipeline` (`params.tier`)                                                                               | engine Vitest                       |
| REQ-DELVE-003                         | Стан на вхід: два входи → два незалежні записи                                                                                              | engine + API integration            |
| REQ-DELVE-004                         | Таблиця §3.3: кожен рядок — тест                                                                                                            | engine Vitest                       |
| REQ-DELVE-005                         | `CLOSED` вхід відмовляє до `closedUntilDay`; після — `FREE` і новий сід                                                                     | engine Vitest                       |
| REQ-DELVE-006                         | Той самий `(seed, profile, version)` → ті самі рівні й та сама кількість рівнів                                                             | engine Vitest, 500 сидів            |
| REQ-DELVE-007                         | Кількість печер ∈ `caveLevels`; обидва краї діапазону трапляються на 500 сидах                                                              | engine Vitest                       |
| REQ-DELVE-008                         | Reload на будь-якому рівні відновлює рівень і позицію                                                                                       | API integration + 1 Playwright spec |
| REQ-DELVE-009                         | Сувій поза боєм → повернення на ту саму позицію; у бою → `CLOSED (FLEE)`                                                                    | engine Vitest                       |
| REQ-DELVE-010                         | Зона вартового не покриває гекс появи героя і гекс прибуття на рівень                                                                       | engine Vitest, 500 сидів            |
| REQ-DELVE-011                         | Крок у зону → бій з **усіма** загонами, чия зона покриває гекс                                                                              | engine Vitest                       |
| REQ-DELVE-012                         | Квест входу завершено → ефекти виконано → `descent` видимий і досяжний                                                                      | engine Vitest                       |
| REQ-DELVE-013                         | ≤ 1 скриня на рівень; скриня з охороною не відкривається, поки охоронці живі                                                                | engine Vitest                       |
| REQ-DELVE-014                         | Ключ завжди досяжний, не проходячи замкнений `descent`                                                                                      | engine Vitest, 500 сидів            |
| REQ-DELVE-015                         | Бос переможений → портал виходу видимий і досяжний                                                                                          | engine Vitest                       |
| REQ-DELVE-016                         | Кожен ефект `EFFECTS` має схему, `tableRule`, тест з id                                                                                     | engine Vitest                       |
| REQ-DELVE-017                         | Ігровий день закінчується після 500 витраченої Волі; наявна подія `GAME_DAY_STARTED`                                                        | engine Vitest                       |
| REQ-DELVE-018                         | Сумарна **номінальна** вартість походу (кроки + дії + SCOUT/ATTACK загонів на найкоротшому маршруті вхід → бос) ∈ `willTarget` на 500 сидах | engine Vitest (D9)                  |
| REQ-BOARD-008 (нове формулювання, D3) | Кожен відрізок (прибуття на рівень → наступний `descent`, з загонами на маршруті) ≤ `recommendedCapacity` у номінальній Волі                | engine Vitest, 500 сидів            |

| REQ-DELVE-019 | **Тверда гарантія — лише «можна спробувати»** (діагностика D9: у ≥ 80 % сидів новачок також може пройти квест входу й повернутися): кемп → вхід → прибуття на рівень 1 → назад у кемп ≤ 50 номінальної Волі для кожного входу. Квест входу й далі новачкові не гарантуються | engine Vitest |
| REQ-DELVE-020 | Виснаження перевіряється **після** дії (у бою — після кінця бою); вихід через вхід рівня 1 безкоштовний. Воля = 0 усередині походу → поразка: герой → кемпінг, похід `CLOSED {reason: EXHAUSTED}`, відкат 1 день. Глухого кута немає | engine Vitest |

**Номінальна Воля** = вартість без знижок від речей і навичок. Генератор і контракти рахують лише номінальну Волю. Знижки — це прогрес героя, вони роблять той самий похід дешевшим.

Чернетка порогів (виміряє D9):

| Вхід   | `recommendedCapacity` | `willTarget` |
| ------ | --------------------- | ------------ |
| Вхід   | `recommendedCapacity` | `willTarget` | `caveLevels` |
| ---    | ---                   | ---          | ---          |
| tier 1 | 80                    | 50–90        | [0, 1]       |
| tier 2 | 150                   | 100–180      | [1, 2]       |
| tier 3 | 250                   | 180–300      | [2, 3]       |

Складність tier росте не від довжини однієї печери, а від кількості рівнів, загонів, охоронюваних скринь і замкнених спусків. Пороги — чернетка: REQ-DELVE-018 вмикається лише в D9 після калібрування симулятором. Ліміт зверху — 500 (R20).

---

## 6. Фази

| Фаза   | Що                                                                                                                                                   | Межі                             | Чатів |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ----- |
| **D0** | Зміцнення генератора: тести REQ-BOARD, `tableRule` для `TERRAIN`, мертвий код, сідований фон, REQ-008 з ATTACK/SCOUT, план синхронізовано            | без змін у грі                   | 1     |
| **D1** | Профіль входу + лінтер вимірів + `tier` → конвеєр; 3 входи на `silesia`                                                                              | контент + engine; печера та сама | 1     |
| **D2** | Стан походу на вхід: `DelveRecord`, `FREE/OPEN/CLOSED`, створення під час входу, вихід, смерть, відкат за ігровим днем, видалення 60 с запечатування | engine + API                     | 2     |
| **D3** | Рівні: `entry` / `cave` / `boss`, `descent`, кидок кількості, видалення всіх рівнів разом                                                            | engine + API + web               | 1–2   |
| **D4** | Сувій: двосторонній портал із походу; сувій у бою = втеча                                                                                            | engine + web                     | 1     |
| **D5** | Вартові: `visionRange` = зона, кілька загонів → один бій, перевірка зон                                                                              | engine + render                  | 1–2   |
| **D6** | Квест входу на рівні 1 + реєстр `EFFECTS`                                                                                                            | engine + web                     | 2     |
| **D7** | Скриня ≤ 1, охорона, ключ і замкнений `descent`                                                                                                      | engine + контент                 | 1     |
| **D8** | Рівень боса + портал виходу                                                                                                                          | engine + контент                 | 1     |
| **D9** | Симулятор для Творця (dev): 500 походів на профіль                                                                                                   | dev                              | 1     |

Порядок: D0 → D1 → D2 → D3 → (D4, D5 у будь-якому порядку) → D6 → D7 → D8 → D9.
Пізніше (поза планом): Гайок і Святилище, префаб-кімнати, квест на проміжному переході (`transitionQuestChance` уже в профілі, логіка — після D6).

---

## 7. Правила для всіх фаз

- Гілка `dungeons-generator-implementation` уже активна. Нових гілок не створювати. Не робити `git commit`.
- Read-only git як `git --no-optional-locks ...`.
- Правила гри — лише в `packages/engine`. Сервер рахує. Web надсилає команди й малює проєкцію.
- Зміни стану — лише через валідовані команди з доменними подіями. Випадковість — лише через сідований RNG.
- `CONTENT_VERSION` не бампати без дозволу Олега.
- Увесь текст UI — через i18n (`uk`, `en`). Селектори — лише в Page Objects.
- Кожна нова механіка має `tableRule`.
- Перша дія у фазі, що міняє наявну поведінку, — характеризаційні тести.
- Наприкінці фази — рядок у журнал §10 і стоп.

---

## 8. Питання перед D2 (D0 і D1 можна починати)

| #   | Питання                                                                                                                                                                                                                                                      | Мій варіант                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Q1  | **Рішення Олега (25.11):** ігровий день закінчується лише після 500 витраченої Волі. UTC-північ, 5 квестів і 3 печери прибираємо. Дошка квестів, ціна Refresh і викуп унікалів працюють від нового дня                                                       | —                                                                                                                         |
| Q2  | Скільки входів на `silesia` і які загони в них?                                                                                                                                                                                                              | 3 входи: tier 1, 2, 3; загони — наявні (`skeleton-pack`, `lone-skeleton`); бос — `bone-court`. Творець потім змінить дані |
| Q3  | Втеча (сувій у бою): що з серцями героя?                                                                                                                                                                                                                     | Серця лишаються як є, похід `CLOSED`                                                                                      |
| W2  | ~~Герой-новачок проходить tier 1 з телепортом?~~ Так (Олег). Але новачок телепорта не має (R21) → див. W5                                                                                                                                                    | —                                                                                                                         |
| W3  | ~~Ціна телепорта~~ Навичка з Path, використання коштує Волі, перевикористати як є (R21)                                                                                                                                                                      | —                                                                                                                         |
| W5  | **Рішення Олега:** новачок і не має пройти tier 1. Йому досить зайти, пройти квест входу, подивитися, на скільки кроків вистачає Волі, відкрити частину карти, можливо знайти скриню без охорони. Повне проходження — після прогресу (запас, речі, телепорт) | —                                                                                                                         |
| W6  | **Рішення (25.11):** виснаження Волі в поході = поразка, як смерть (REQ-DELVE-020). Як нуль Волі працює зараз — перевіряє D2a                                                                                                                                | —                                                                                                                         |
| W4  | Нижня межа знижок: скільки мінімум коштує крок чи дія з усіма знижками?                                                                                                                                                                                      | Не менше 1 Волі за дію; крок — не менше 1 (або 0.5, якщо Воля дробова)                                                    |

---

## 9. Промпти фаз

### D0 — Зміцнення генератора

```text
Phase D0 - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-phase, hexoflat-engine.
Read first: docs/architecture/DUNGEON-GENERATOR-PLAN.md §0, §2, §6 D0, §7; docs/BOARD-GENERATOR-PLAN.md §7, §9, §13, journal §15.

Goal: the board generator passes its own contracts fully; no gameplay change.

Do:
1. Tests (engine Vitest), names contain the REQ id:
   - REQ-BOARD-002: all 4 frame corners void or water for every static board and for CAVE_MODEL over 500 seeds.
   - REQ-BOARD-003: rename/extend boards/pipeline/world-map-registry-parity.test.ts so its name has REQ-BOARD-003.
   - REQ-BOARD-004: static boards (camping, silesia, silesia-north): every interactable object and exit reachable.
   - REQ-BOARD-005: each region >= 19 passable hexes (not the sum); each neck 1-2 hexes wide; 500 seeds.
   - REQ-BOARD-011: registry test also fails when a piece has no test file containing its id; covers TERRAIN entries.
2. Add one test per piece that lacks one, name contains the piece id: seeker-field, seeker-border, seeker-camp, battle-features, battle-cover, hexagon, void, squads, shape, tactical-budget.
3. boards/terrain.ts: add tableRule (one sentence, physical table) to every TERRAIN entry.
4. REQ-BOARD-008 (boards/will-budget.test.ts): include ATTACK and SCOUT Will costs for squads on the route to the treasure. If the budget fails, adjust CAVE_MODEL data, not the rule; report the numbers.
5. map/models/hex-map-model.ts:174: replace Math.random with a value derived from tile coordinates (deterministic). utils/random.ts defaultRandom: remove if grep finds no callers.
6. Dead code: DungeonBoardDescriptor (boards/board-descriptors.ts:8), boardSeed and GENERATION_VERSION (boards/board-seed.ts) - delete only if grep finds no production reader; else list readers and keep.
7. docs/BOARD-GENERATOR-PLAN.md: mark V7 as reverted in §13; remove or mark "not implemented" shore, portal, area, stepCost (B21); state that WHERE is a closed Zod object, not a registry.

Do not: change any board output (parity tests must stay green), movement, battle, Will rules, CONTENT_VERSION. Do not touch HexMapProvider/WorldGenerator.

Acceptance:
- All REQ-BOARD-001..011 tests exist by id and pass.
- Board outputs byte-identical to before (existing parity tests green).
- pnpm lint, typecheck, test green; no threshold raised. No e2e.

If blocked: a test exposes a real generator bug -> stop, report seed and file:line.
Report: journal row in docs/architecture/DUNGEON-GENERATOR-PLAN.md §10; list of changed files; deleted symbols; open questions. Stop.
```

### D1 — Профіль входу

```text
Phase D1 - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-phase, hexoflat-engine.
Read first: docs/architecture/DUNGEON-GENERATOR-PLAN.md §1 (R1-R22), §3.1, §5 (REQ-DELVE-001, 002), §6 D1, §7, §8, journal §10 (D0 row).
Starting points: boards/board-dimension.ts, world/server-world.ts:167, content/boards/models/cave.ts, content/boards/static/silesia.ts, the CAVE_ENTRANCE object content.

Record in journal §10 first (Oleh's decisions since D0):
- Will budget is a difficulty measure, not a completion guarantee (R19, R22). A base hero (50 Will, no teleport) is not expected to finish any delve. Max capacity 500 (R20). Teleport is a Path skill, reused as is (R21). No per-level budget <= 40.
- Contracts count nominal Will (no item/skill discounts).
- REQ-DELVE-019 (D6): camp -> entrance -> arrival on level 1 -> camp <= 50 nominal Will for every entrance.
- REQ-BOARD-008 is redefined in D3 (every leg <= recommendedCapacity); keep the current test unchanged now.
- Q1: the game day ends only after 500 spent Will (implemented in D2a).
- D0 answers: trees inside a forest count as reachable by chopping, barrier mountains do not; 19 passable = floor before objects; initialTileImage = debt line; plan path stays docs/architecture/.

Goal: every cave entrance has a validated DelveProfile and its tier reaches the board pipeline; the cave plays as before.

Do:
1. content/delves/delve-profile-schema.ts: Zod DelveProfileSchema exactly as plan §3.1, incl. recommendedCapacity (int, 1..500) and willTarget [min, max] (int, min <= max <= 500). All fields validated now.
2. content/delves/*.ts: 3 silesia profiles (recommendedCapacity / willTarget / caveLevels): tier 1 80/[50,90]/[0,1], tier 2 150/[100,180]/[1,2], tier 3 250/[180,300]/[2,3]. Drafts; D9 calibrates. Existing squad ids only; boss squad bone-court.
3. Linter test REQ-DELVE-001: NOWHERE dimension rejected; a squad whose creature dimension != profile dimension and not in allowForeign rejected; every referenced squad/quest/recipe id exists.
4. Entrance object gets delveProfileId. silesia drawing: 3 cave entrances on different sides; each entrance at most as many steps from camping-entrance as the current cave entrance. REQ-BOARD-002/004/008 green for every entrance.
5. Pass params { tier } from the profile into runBoardPipeline at cave creation (world/server-world.ts:167). Test REQ-DELVE-002.
6. Until D2 all three entrances share the one existing cave state - write this as a known limitation in journal §10.

Do not: change cave state/persistence, battle, Will rules, game day, fog, CAVE_MODEL. Do not bump CONTENT_VERSION (ask Oleh if a schema change requires it).

Acceptance:
- REQ-DELVE-001, REQ-DELVE-002 green (engine Vitest).
- REQ-BOARD-* green; if entrance coordinates changed, update apps/playwright test data and run only the affected spec.
- pnpm lint, typecheck, test green; no threshold raised.

If blocked: CONTENT_VERSION bump needed, or no silesia layout keeps REQ-BOARD-008 green for 3 entrances -> stop and ask Oleh.
Report: journal row §10; profile ids; entrance coordinates and camp->entrance steps; open questions. Stop.
```

### D2 — Стан походу на вхід

Поділ: **D2a** (engine) і **D2b** (API + web). Кожна частина — окремий чат.

```text
Phase D2a - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-phase, hexoflat-engine.
Read first: docs/architecture/DUNGEON-GENERATOR-PLAN.md §1 (R10-R22), §3.1-§3.3, §5 (003-006, 017, 020), §6 D2, §8, journal §10 (D0, D1 rows and limitations).
Starting points: world/world-leave.ts:47-63, world/respawn-world.ts, world/travel.ts:162,185, world/server-world.ts:167, game-day/game-day.ts, content/game-day.content.ts, knowledge/will.ts, quests/quest-board.ts:98, trade/unique-buyback.ts:49.

Goal: the engine models one DelveRecord per entrance (FREE/OPEN/CLOSED) with a cooldown counted in game days, and a game day ends only after 500 spent Will.

Do:
1. Characterization tests first (engine Vitest): leave cave, respawn after death, travel into cave, current game-day end, current zero-Will behaviour, current capacity with bonuses.
2. delves/delve-record.ts: DelveRecord (§3.2) + pure transitions for §3.3 rows: enter FREE / OPEN / CLOSED, leave via entrance, death, exhaustion, boss (reason only; boss logic is D8). Not in scope: portal and flee rows (D4), descent (D3). One level in D2: index 0, kind 'cave'.
3. Commands + events: ENTER_DELVE, LEAVE_DELVE; DELVE_OPENED, DELVE_CLOSED {reason: DEATH|EXHAUSTED|BOSS|FLEE}, DELVE_FREED. Seed = derive(heroId, entranceId, openCounter) via the seeded RNG.
4. The cave is created only by ENTER_DELVE from the entrance's own profile (tier, recipe). Remove every other creation path: world-leave.ts:60, login, respawn (closes D1 limitation 2).
5. Remove the 60 s sealing stub (world-leave.ts:56 path) and its tests; CLOSED replaces it.
6. Game day (Q1): a day ends only when spent Will in the day reaches 500. Count every WILL_SPENT reason (incl. combat boost and equipment). Remove UTC midnight, 5 quests and 3 caves as day-end conditions. Keep the existing GAME_DAY_STARTED event; do not add GAME_DAY_ENDED. Quest board, Refresh price and unique buy-back keep working on the new day (update their tests with the reason).
7. Cooldown: DELVE_CLOSED sets closedUntilDay = currentDay + profile.cooldownDays; ENTER_DELVE on CLOSED is refused with the day number; on GAME_DAY_STARTED records with currentDay >= closedUntilDay are removed (DELVE_FREED).
8. Exhaustion (REQ-DELVE-020): after an action resolves (inside a battle: after battle end), Will == 0 inside a delve -> DELVE_CLOSED {EXHAUSTED}, hero -> camp. LEAVE_DELVE via the level-1 entrance costs 0 Will.
9. Will capacity cap 500 (R20): clamp after all bonuses; test with bonuses summing above 500.
10. An open delve never rebuilds on recipe.version change; a new delve uses the current recipe.

Do not: API, persistence, web, migration of saves (D2b); portal, flee, battle rules, levels; CONTENT_VERSION.

Acceptance:
- REQ-DELVE-003 (engine part), 004 (rows in scope), 005, 006 (500 seeds), 017, 020 green (engine Vitest).
- Characterization tests green, or updated with a one-line reason each.
- pnpm lint, typecheck, test green; no threshold raised. No e2e.

If blocked: the game cannot run because the API still creates the cave the old way -> keep a minimal adapter, list it for D2b, do not change API logic.
Report: journal row §10; events/commands added; removed day-end conditions; behaviour changes vs characterization; adapters left for D2b. Stop.
```

```text
Phase D2b - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-phase, hexoflat-web-state, hexoflat-e2e.
Read first: docs/architecture/DUNGEON-GENERATOR-PLAN.md §3.2, §3.3, §5 (003, 008), journal §10 (D2a row).
Starting points: apps/api/src/world/world.service.ts:105,299,399,691, apps/api/src/world/world-documents.ts, apps/api/src/expedition/expedition-store.ts, world/client-projection.ts.

Goal: the server stores DelveRecords per entrance and level documents per delve; the client shows entrance state.

Do:
1. Characterization API integration tests for current cave save/restore and abandoned-defeat close (world.service.ts:691).
2. Persist DelveRecord per (hero, entranceId); level document id srv-world:delve:<entranceId>:<index>; replace the LocationKey-based cave index (world.service.ts:105).
3. Deleting a delve deletes all its level documents in one operation.
3b. Saved silesia of an existing hero: on read, add missing delve entrances from the current drawing with their delveProfileId (idempotent migration, pattern of installCampFacilities); existing entrance gets its profile id. Test: old save -> 3 entrances with profiles; second read changes nothing.
3c. Leaving a delve (any reason that returns to the main map via the entrance) places the hero next to the entrance he used, not a fixed hex.
4. Projection: entrance state (FREE / OPEN / CLOSED until day N) - no hidden data (seed) to the client.
5. Web: entering a CLOSED entrance shows i18n message "Закрито до дня {n}" / "Closed until day {n}".
5b. Web: hovering an entrance shows i18n "Рекомендовано: {n} Волі" / "Recommended: {n} Will" from profile.recommendedCapacity, plus its state.
6. Playwright (one new spec, Feature layer only): enter entrance A, leave via entrance; enter A again -> new cave; entrance B state independent. Run only this spec.

Do not: engine rules (D2a owns them), levels, portal, battle.

Acceptance: REQ-DELVE-003 (API), REQ-DELVE-008 (single level) green; the new spec green; pnpm lint, typecheck, test green.
Report: journal row §10; document ids; migration note for old saves (Oleh is the only user - old cave docs may be dropped, say how). Stop.
```

### D3 — Рівні походу

```text
Phase D3 - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-phase, hexoflat-engine, hexoflat-render, hexoflat-e2e.
Read first: docs/architecture/DUNGEON-GENERATOR-PLAN.md §1 R1, R16, §3.3, §3.4, §5 (006-008), journal §10.
Starting points: delves/delve-record.ts, content/boards/models/cave.ts, boards/pipeline/pieces (entry, exits), world/travel.ts.

Goal: a delve has levels entry -> 0..N cave -> boss, connected by descent objects.

Do:
1. On DELVE_OPENED roll cave level count in profile.caveLevels with the delve seed; levels list = [entry, cave x n, boss]. Build a level lazily on first arrival (DELVE_LEVEL_BUILT).
2. Recipe delve-entry: small cave (2-3 blobs), no squads, no chest; descent placed hidden (D6 reveals it). Until D6, descent on the entry level is visible so the flow is playable - mark with a TODO(D6) and a journal note.
3. Recipe for boss level: CAVE_MODEL variant with profile.boss squad required in deep, params tier + 1 for the boss only. Exit portal object placed hidden (D8 reveals it).
4. GATES piece descent: new object kind DELVE_DESCENT, own sprite key (Oleh adds art; use a placeholder sprite), action ENTER (normal Will cost of a portal). Arrival: hero on a free hex next to the level's entry point; remembered position per level wins.
5. Going back up: the level's entry point leads to the previous level; on level 1 it is the delve exit (LEAVE_DELVE).
6. Closing a delve deletes all levels together.
7. Tests: REQ-DELVE-006, 007 (500 seeds), 008 (reload on level 2) - engine Vitest + API integration; extend the D2b spec: descend, reload, still on level 2. Run only that spec.

Do not: quest logic, watchers, chests, boss portal reveal, flee.

Acceptance: REQ-DELVE-006/007/008 green; REQ-BOARD-* green for new recipes (add them to the 500-seed tests); pnpm lint, typecheck, test green.
Report: journal row §10; new recipe ids; sprite keys Oleh must provide. Stop.
```

### D4 — Сувій і втеча

```text
Phase D4 - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-phase, hexoflat-engine, hexoflat-web-state.
Read first: docs/architecture/DUNGEON-GENERATOR-PLAN.md §1 R10, R12, §3.3 (portal, flee rows), §5 (009), §8 Q3 answer in journal §10.
Starting points: portal/portal-rules.ts:56,64,66,93, portal/apply-portal.ts:60-112, world/portal-world.ts:87.

Goal: the return scroll keeps an open delve and returns the hero to the same spot; using it in battle is a flee that closes the delve.

Do:
1. Characterization tests for current scroll rules in cave, battle, camp.
2. Scroll outside battle inside a delve: hero -> camp; DelveRecord stays OPEN; a return portal in camp leads to the saved level and position. Remove the "replace cave on portal exit" path (portal-world.ts:87).
3. Scroll inside a battle that started in a delve: allowed; battle ends with FLEE (no graves, no loot); DELVE_CLOSED {reason: FLEE}; hero -> camp; hearts per Q3.
4. Battle outside a delve: scroll stays refused as now.
5. i18n confirm text before a flee: "Втеча закриє підземелля до дня {n}" / "Fleeing closes the dungeon until day {n}".

Do not: other §3.3 rows, battle rules, Will costs.
Acceptance: REQ-DELVE-009 green (engine Vitest); characterization tests updated with reason; pnpm lint, typecheck, test green.
Report: journal row §10. Stop.
```

### D5 — Вартові

```text
Phase D5 - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-phase, hexoflat-engine, hexoflat-render.
Read first: docs/architecture/DUNGEON-GENERATOR-PLAN.md §1 R7, R8, §5 (010, 011), journal §10.
Starting points: squads/apply-squad.ts:80,85, hero-movement/apply-move-hero.ts:38, squads/squad-actions.ts:55,62, squads/squad-battle.ts:81,148, content/creatures.content.ts (visionRange).

Goal: squad tokens in a delve have a vision zone; entering any zone starts one battle with every squad whose zone covers that hex.

Do:
1. Characterization tests for the current archer-watch ambush and single-squad engagement.
2. Zone radius = max visionRange of the squad's creatures (hex distance). Zone works through fog (ambush). tableRule: "When the hero steps onto a hex within N of a squad token, stop and fight every squad whose zone contains that hex."
3. Movement: the step that enters a zone hex is the last step; then one engagement with squadIds[] (replace the single squadId at squad-actions.ts:62). Battle map receives all squads' creatures; graves and token removal for all.
4. CHECKS piece zones-clear: no zone covers the hero arrival hex of a level or the descent hex. Add it to cave and boss recipes. REQ-DELVE-010 over 500 seeds.
5. Render: show a zone outline only for revealed tokens (soft tint), behind import of the existing overlay pattern.
6. Cave squads in profiles get creatures with visionRange >= 1 (data).

Do not: chest guards (D7), battle rules, Will costs.
Acceptance: REQ-DELVE-010/011 green; REQ-BOARD-* green; pnpm lint, typecheck, test green.
Report: journal row §10; zone radii per squad. Stop.
```

### D6 — Квест входу і ефекти

Поділ: **D6a** (реєстр `EFFECTS`) і **D6b** (квест на рівні 1).

```text
Phase D6a - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-phase, hexoflat-engine.
Read first: docs/architecture/DUNGEON-GENERATOR-PLAN.md §3.5, §5 (016), journal §10.

Goal: a registry of board effects that any trigger can run.

Do:
1. effects/registry.ts: EFFECTS entries { id, schema, run, tableRule } for reveal-object, remove-object, clear-fog, start-battle, unlock. run is a pure function over the board state that emits domain events (EFFECT_APPLIED {effectId, target}).
2. Hidden objects: object flag hidden (additive in tile model and save). Rule: a hidden object is not rendered and not interactable; its hex is not walkable (so a reveal never lands on the hero); the client projection does not include hidden objects. Board reachability checks treat the hidden object as revealed (it must be reachable after reveal).
3. Command APPLY_EFFECTS {effects[]} internal to the engine (not callable by the client).
4. REQ-DELVE-016 registry test (schema, tableRule, test with id per entry).

Do not: quest wiring, chest, boss.
Acceptance: REQ-DELVE-016 green; one test per effect; pnpm lint, typecheck, test green.
Report: journal row §10. Stop.
```

```text
Phase D6b - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-phase, hexoflat-engine, hexoflat-web-state.
Read first: docs/architecture/DUNGEON-GENERATOR-PLAN.md §1 R2, §3.4 (entry), §5 (012), journal §10 (D6a row).
Starting points: quests/seeker-actions.ts:180-198, quests/seeker-commands.ts, quests/cloned-field.ts:38, quests/resolve-seeker-path.ts:17,50-58, quests/world-entrances.ts:61,78, apps/api/src/world/world.service.ts:299.

Goal: the entry level holds a quest from profile.entryQuests; completing it runs its effects and reveals the descent.

Do:
1. Characterization tests for the current seeker quest flow (start, QUEST_COMPLETED, QUEST_FAILED).
2. Entry quest content: { questId, effectsOnComplete: Effect[], effectsOnFail?: Effect[] } validated by Zod; default effectsOnComplete = [reveal-object: descent].
3. delve-entry recipe places a quest object (sprite placeholder) and the hidden descent (remove the D3 TODO).
4. Interacting with the quest object starts the seeker quest on a cloned field of the entry level (reuse cloned-field.ts). On QUEST_COMPLETED return the hero to the entry level and APPLY_EFFECTS. On QUEST_FAILED the quest object stays and can be retried (normal Will costs).
5. A quest may carry start-battle in its effects (R2: quest can start a fight).
6. REQ-DELVE-012: completion -> descent visible and reachable.

Do not: change seeker quest rules or the quest board.
Acceptance: REQ-DELVE-012 green; seeker characterization green; pnpm lint, typecheck, test green; extend the delve Playwright spec: solve entry quest -> descent appears (run only that spec).
Report: journal row §10. Stop.
```

### D7 — Скриня, охорона, ключ

```text
Phase D7 - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-phase, hexoflat-engine.
Read first: docs/architecture/DUNGEON-GENERATOR-PLAN.md §1 R9, §3.1 (chestChance, guardedChestChance), §5 (013, 014), journal §10.
Starting points: chests/create-chest-containers.ts:10, content/constructions.content.ts:227, quests/seeker-content.ts:17, CAVE_MODEL objects.

Goal: a cave level has at most one chest, sometimes guarded; a guarded chest may hold the key that unlocks the descent.

Do:
1. CAVE_MODEL treasure rule: count 1 with chance profile.chestChance (replace the always-one treasure for delve cave levels only).
2. Guarded chest: with guardedChestChance place a squad next to the chest with link guards: <chestId>. OPEN on a chest with living guards runs start-battle with all its guards; after victory OPEN works normally.
3. Key: when a level has a guarded chest, the descent spawns locked and the chest contents include a KEY item for this delve; using it on the descent runs unlock. Key item is delve-bound and vanishes when the delve closes.
4. REQ-DELVE-013, REQ-DELVE-014 over 500 seeds (key reachable without passing the descent).
5. tableRule for guards and key.

Do not: loot tables, loot generator, battle rules.
Acceptance: REQ-DELVE-013/014 green; REQ-BOARD-* green; pnpm lint, typecheck, test green.
Report: journal row §10. Stop.
```

### D8 — Рівень боса

```text
Phase D8 - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-phase, hexoflat-engine.
Read first: docs/architecture/DUNGEON-GENERATOR-PLAN.md §1 R10, R13, §3.3 (boss row), §3.4 (boss), §5 (015), journal §10.
Starting points: content/loot-tables.content.ts:82-89, battle/collect.ts, squads/squad-battle.ts:193.

Goal: defeating the boss squad reveals the exit portal; any exit after that closes the delve.

Do:
1. On victory over profile.boss squad: bossDefeated = true; APPLY_EFFECTS reveal-object on the hidden exit portal.
2. Exit portal ENTER -> hero to the main map next to the delve entrance; DELVE_CLOSED {reason: BOSS}.
3. Any other exit after bossDefeated (scroll, entrance) also closes with reason BOSS.
4. Boss loot uses the existing boss loot table (no changes).
5. REQ-DELVE-015 + §3.3 boss row tests.

Do not: loot tables, battle rules.
Acceptance: REQ-DELVE-015 green; REQ-DELVE-004 all rows green; pnpm lint, typecheck, test green; extend the delve Playwright spec to the boss exit only if a test hook can win the battle; otherwise report why not.
Report: journal row §10. Stop.
```

### D9 — Симулятор для Творця

```text
Phase D9 - docs/architecture/DUNGEON-GENERATOR-PLAN.md (hexoflat / Path of Will)
Branch dungeons-generator-implementation is already checked out by Oleh. Do NOT create branches. Do NOT run git commit.
Reply to Oleh in Ukrainian.

Load skills: hexoflat-phase, hexoflat-engine.
Read first: docs/architecture/DUNGEON-GENERATOR-PLAN.md §3, §5, journal §10.

Goal: Oleh can see the statistics of 500 delves per profile without playing them.

Do:
1. delves/simulate-delves.ts (pure, engine): for a profile and N seeds build all levels and measure: level count distribution, squads per level, guarded chest share, key share, entry->descent steps, Will cost of the shortest route entry->boss incl. ATTACK/SCOUT, failed attempts and fallback use.
2. A pnpm script in the engine package prints a table per profile (no files written).
3. Dev panel tab "Походи": same table for the current entrance profile.
4. Test: simulation is deterministic for the same seeds.

Do not: change generation.
Acceptance: script runs for the 3 silesia profiles in under 30 s; test green; pnpm lint, typecheck, test green.
Report: journal row §10 with the table for the 3 profiles. Stop.
```

---

## 10. Журнал прогресу

| Дата       | Фаза               | Результат                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 25.11.2026 | R0                 | Розвідка: генератор V0–V6 робочий, V7 відкочено; 358 тестів зелених; печера 72–99 прохідних, 4.2 сусіди. План D0–D9 створено                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 25.11.2026 | D2a                | Рушій: `DelveRecord` на вхід (`progress.delves`), команди `ENTER_DELVE`/`LEAVE_DELVE`, події `DELVE_OPENED`/`CLOSED`/`FREED`/`REJECTED`; печеру створює лише `ENTER_DELVE`; запечатування 60 с видалено; ігровий день = 500 Волі (усі причини), UTC/5 квестів/3 печери прибрано; виснаження; місткість Волі ≤ 500. REQ-DELVE-003 (engine), 004, 005, 006 (500 сидів), 017, 020 зелені. Адаптери для D2b: `settleExhaustion` для кроку/дії/тіку не викликається в API; веб не обробляє виснаження після перемоги; печера-заглушка при вході в гру, `relocate` і застарілому документі; 5-й параметр `createServerWorld` + `SHARED_CAVE_PROFILES`; `srv-index` тримає лише останній рівень; документи покинутих рівнів не видаляються; `replaced` завжди `null`; `progress.sealedUntil` + порт відродження + `respawn-schedule`; повернення до першого входу (3c); веб-текст `DELVE_CLOSED`; `mapId` у формі UUID замість `delve:<entranceId>:<index>` |
| 25.11.2026 | D2a, рішення Олега | Виснаження не спрацьовує, поки герой стоїть на гексі прибуття першого рівня (`levels[0].arrival`), бо вихід звідти безкоштовний. Прийнято: `mapId` у формі UUID, сід із серверним секретом, подія `DELVE_REJECTED`. Журнал D0/D1 (`git show fc453bd9:docs/architecture/DUNGEON-GENERATOR-PLAN.md`) і пороги 80/150/250 відновлює й виправляє D2b                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
