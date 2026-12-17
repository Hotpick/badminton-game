# Badminton game

Дизайн, правила, керування, етапи — `docs/DESIGN.md`.
Як механіка працює зараз (реальні числа з коду) — `docs/mechanics.md`; змінив параметр геймплею — онови його.
Позиційна гра й зони корту (готовність, база, відновлення, план етапів E1–E4, метрики) — `docs/specs/S001-court-positioning.md`;
заміри — `POSITIONING_AUDIT=1 npx vitest run src/sim/positioning.audit.test.ts --silent=false`.

## Перш ніж міняти геймплей (`src/sim`, `src/ai`)
Читай `docs/specs/INDEX.md` — реєстр механік (зроблено / заплановано). Процес і шаблон — `docs/specs/README.md`.
- Файли задачі перетинаються з Touches якоїсь spec → прочитай її Invariants і Stages.
- Зміна ламає інваріант або суперечить planned/approved spec → стоп, спитай користувача. Інваріант сам не міняй.
- Нова механіка → spec зі статусом `planned`, код лише після ОК (`approved`). Фікс/тюнінг → рядок у Changelog spec.
- Тест інваріанту має id у назві (`S001-I2: …`); `src/sim/specs.test.ts` це перевіряє. Коміт: `S001/E3: …`.

## Перш ніж чіпати моделі гравців
Читай `docs/athlete-model.md` (конвеєр, координати, розміри кісток, фази удару, футворк, тести,
SVG-перевірка). Не перечитуй увесь `render/athletePose.ts`, поки не знаєш, який блок потрібен.
Після зміни устрою моделі — онови цей документ.

## Команди
- `npx vitest run src/render` — тести моделі; `npm test` — усі; `npm run typecheck`.
- Прев'ю: `.claude/launch.json` → `dev` (5173).
