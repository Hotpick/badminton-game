import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Робочі копії інших сесій (git worktree) лежать у .claude/worktrees — їхні тести не наші.
    exclude: [...configDefaults.exclude, '.claude/**'],
  },
});
