const KEY = 'passtuck.telegram.initData';

function capture(): string | null {
  try {
    const fromHash = new URLSearchParams(location.hash.slice(1)).get('tgWebAppData');
    if (fromHash) {
      sessionStorage.setItem(KEY, fromHash);
      history.replaceState(history.state, '', location.pathname + location.search);
      return fromHash;
    }
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export const telegramInitData = capture();

export const inTelegram = telegramInitData !== null;
