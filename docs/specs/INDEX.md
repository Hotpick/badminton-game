# Реєстр специфікацій

Читай перед будь-якою зміною геймплею в `src/sim` чи `src/ai`. Процес — `README.md`.
Статуси (у таблиці — латинськими кодами): `planned` — заплановано, `approved` — погоджено,
`done` — зроблено, `superseded by Sxxx` — замінено іншою spec, `dropped` — відкинуто.

| Id | Механіка | Статус | Зачіпає | Spec |
|---|---|---|---|---|
| S001 | Позиційна гра: готовність, відновлення, динамічна база, ролі зон (E1–E4) | done | src/sim/player.ts, src/sim/shots.ts, src/sim/world.ts, src/ai/aiPlayer.ts, src/render/playerView.ts | [S001-court-positioning.md](S001-court-positioning.md) |
| S002 | Фізика волана й корт | done | src/sim/shuttle.ts, src/sim/trajectory.ts, src/sim/constants.ts | спадкова: `DESIGN.md` §Реалізм, `mechanics.md` §2 |
| S003 | Пересування й футворк: швидкості, випад, спліт-степ, досяжність | done | src/sim/player.ts | спадкова: `DESIGN.md` §Футворк, `mechanics.md` §4 |
| S004 | Замах, таймінг, якість контакту, вибір удару | done | src/sim/swing.ts, src/sim/shots.ts, src/sim/shotPresets.ts, src/sim/world.ts | спадкова: `DESIGN.md` §Удари, `mechanics.md` §5–7 |
| S005 | Правила, подача, рахунок, матч | done | src/sim/rules.ts, src/modes/match.ts | спадкова: `DESIGN.md` §Матч, `mechanics.md` §8 |
| S006 | Гра вдвох | done | src/modes, src/input | спадкова: `DESIGN.md` §Гра вдвох |
| S007 | AI: реакція, рух, ваги ударів, рівні | done | src/ai/aiPlayer.ts | спадкова: `DESIGN.md` §AI, `mechanics.md` §9, §11 |
| S008 | Навчання: курс з 11 уроків і бібліотека механік (урок / практика) | done | src/modes/tutorial.ts, src/modes/lessons.ts, src/modes/drillFeeds.ts, src/modes/hitDrill.ts, src/modes/mode.ts, src/ui/menu.ts, src/ui/pauseScreen.ts, src/ui/tutorialProgress.ts, src/main.ts, src/sim/world.ts, src/ai/aiPlayer.ts, src/modes/finalLesson.ts, src/modes/match.ts, src/input/touch.ts | [S008-tutorial.md](S008-tutorial.md) |
| S009 | Сторона удару: гістерезис, round-the-head, обмеження бекхенду над головою, причини промаху, налагоджувальний шар (E1–E4) | approved | src/sim/world.ts, src/sim/swing.ts, src/sim/shots.ts, src/sim/player.ts, src/ai/aiPlayer.ts, src/modes/hitDrill.ts, src/modes/shotLab.ts, src/render/athletePose.ts | [S009-stroke-side.md](S009-stroke-side.md) |
