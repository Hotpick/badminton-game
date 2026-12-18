if (import.meta.env.DEV && /^\/skeleton-lab\/?$/.test(location.pathname)) {
  void import('./skeletonLab/page');
} else if (import.meta.env.DEV && /^\/character-lab\/?$/.test(location.pathname)) {
  void import('./characterLab/page');
} else if (import.meta.env.DEV && /^\/arena-preview\/?$/.test(location.pathname)) {
  void import('./arenaPreview/page');
} else {
  void import('./main');
}
