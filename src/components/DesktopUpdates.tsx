import { useEffect, useState } from 'react';
import type { DesktopUpdateState, DesktopUpdates as Bridge } from '../api';
import { t, useLocale } from '../i18n';

const RELEASES_URL = 'https://github.com/passtuck/download/releases/latest';

function useUpdateState(bridge: Bridge): DesktopUpdateState | null {
  const [state, setState] = useState<DesktopUpdateState | null>(bridge.initial);
  useEffect(() => {
    let alive = true;
    bridge.get().then((s) => alive && setState(s)).catch(() => {});
    const off = bridge.subscribe((s) => alive && setState(s));
    return () => {
      alive = false;
      off();
    };
  }, [bridge]);
  return state;
}

function statusText(s: DesktopUpdateState): string | null {
  switch (s.status) {
    case 'checking':
      return t('desk.checking');
    case 'latest':
      return t('desk.latest');
    case 'available':
      return t('desk.available', { version: s.version ?? '' });
    case 'downloading':
      return t('desk.downloading', { version: s.version ?? '', percent: s.percent });
    case 'downloaded':
      return t('desk.ready', { version: s.version ?? '' });
    case 'error':
      return t('desk.error', { error: s.error ?? '' });
    case 'unsupported':
      return t('desk.unsupported');
    default:
      return null;
  }
}

export function DesktopUpdates({ bridge }: { bridge: Bridge }) {
  useLocale();
  const state = useUpdateState(bridge);
  const [busy, setBusy] = useState(false);
  if (!state) return null;

  const check = async () => {
    setBusy(true);
    try {
      await bridge.check();
    } finally {
      setBusy(false);
    }
  };

  const text = statusText(state);
  const checking = busy || state.status === 'checking' || state.status === 'downloading';

  return (
    <div className="desk-updates">
      <p className="gh-note">{t('desk.version', { version: state.current })}</p>
      {state.supported && (
        <div className="gh-check">
          <input id="set-auto-update" type="checkbox" checked={state.autoUpdate} onChange={(e) => void bridge.setAuto(e.target.checked)} />
          <label htmlFor="set-auto-update">
            <span className="gh-label">{t('desk.auto')}</span>
            <span className="gh-note">{t('desk.autoHint')}</span>
          </label>
        </div>
      )}
      {text && (
        <p className={`desk-status ${state.status}`} role="status" aria-live="polite">
          {text}
        </p>
      )}
      {state.status === 'downloading' && (
        <div className="desk-progress" aria-hidden="true">
          <span style={{ width: `${Math.max(2, state.percent)}%` }} />
        </div>
      )}
      <div className="desk-actions">
        {state.status === 'downloaded' ? (
          <button type="button" className="pill primary" onClick={() => void bridge.install()}>
            {t('desk.restart')}
          </button>
        ) : state.status === 'available' ? (
          <button type="button" className="pill primary" onClick={() => window.open(RELEASES_URL, '_blank', 'noopener')}>
            {t('desk.download')}
          </button>
        ) : (
          state.supported && (
            <button type="button" className="pill" disabled={checking} onClick={() => void check()}>
              {t('desk.check')}
            </button>
          )
        )}
        {window.desktop?.openLogs && (
          <button type="button" className="pill" onClick={() => void window.desktop?.openLogs?.()}>
            {t('desk.logs')}
          </button>
        )}
      </div>
    </div>
  );
}
