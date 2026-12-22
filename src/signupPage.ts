const PAGE = /^[a-z0-9][a-z0-9/-]{0,99}(~[a-z]{1,12})?$/;

export const signupPage = (function capture(): string | undefined {
  const url = new URL(location.href);
  const raw = url.searchParams.get('from');
  if (raw === null || !/^\/signup\/?$/.test(url.pathname)) return undefined;
  url.searchParams.delete('from');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  return PAGE.test(raw) ? raw : undefined;
})();
