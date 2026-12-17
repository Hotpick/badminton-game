if (import.meta.env.DEV && /^\/character-lab\/?$/.test(location.pathname)) {
  void import('./characterLab/page');
} else {
  void import('./main');
}
