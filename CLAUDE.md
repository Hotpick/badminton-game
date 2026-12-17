# Badminton game

Дизайн, правила, керування, етапи — `docs/DESIGN.md`.
Як механіка працює зараз (реальні числа з коду) — `docs/mechanics.md`; змінив параметр геймплею — онови його.
Позиційна гра й зони корту (готовність, база, відновлення, план етапів E1–E4, метрики) — `docs/court-positioning.md`;
заміри — `POSITIONING_AUDIT=1 npx vitest run src/sim/positioning.audit.test.ts --silent=false`.

## Перш ніж чіпати моделі гравців
Читай `docs/athlete-model.md` (конвеєр, координати, розміри кісток, фази удару, футворк, тести,
SVG-перевірка). Не перечитуй увесь `render/athletePose.ts`, поки не знаєш, який блок потрібен.
Після зміни устрою моделі — онови цей документ.

## Команди
- `npx vitest run src/render` — тести моделі; `npm test` — усі; `npm run typecheck`.
- Прев'ю: `.claude/launch.json` → `dev` (5173).
