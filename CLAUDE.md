# Badminton game

Дизайн, правила, керування, етапи — `docs/DESIGN.md`.

## Перш ніж чіпати моделі гравців
Читай `docs/athlete-model.md` (конвеєр, координати, розміри кісток, фази удару, футворк, тести,
SVG-перевірка). Не перечитуй увесь `render/athletePose.ts`, поки не знаєш, який блок потрібен.
Після зміни устрою моделі — онови цей документ.

## Команди
- `npx vitest run src/render` — тести моделі; `npm test` — усі; `npm run typecheck`.
- Прев'ю: `.claude/launch.json` → `dev` (5173).
