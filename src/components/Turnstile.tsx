import { useEffect, useRef } from 'react';
import { getLocale } from '../i18n';

interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  remove(id: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile')));
    s.onerror = () => {
      loading = null;
      s.remove();
      reject(new Error('turnstile'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export function Turnstile({ siteKey, onToken, onError }: { siteKey: string; onToken: (token: string) => void; onError: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const cb = useRef({ onToken, onError });
  cb.current = { onToken, onError };

  useEffect(() => {
    let id: string | null = null;
    let alive = true;
    loadTurnstile().then(
      (ts) => {
        if (!alive || !box.current) return;
        id = ts.render(box.current, {
          sitekey: siteKey,
          action: 'signup',
          theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
          language: getLocale(),
          size: 'flexible',
          callback: (token: string) => cb.current.onToken(token),
          'expired-callback': () => cb.current.onToken(''),
          'error-callback': () => {
            cb.current.onToken('');
            cb.current.onError();
          },
        });
      },
      () => alive && cb.current.onError(),
    );
    return () => {
      alive = false;
      if (id) window.turnstile?.remove(id);
    };
  }, [siteKey]);

  return <div ref={box} className="turnstile" />;
}
