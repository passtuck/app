import { useEffect, useState } from 'react';
import type { DesktopPrompt } from '../api';
import { t, useLocale } from '../i18n';
import { Dialog } from './Dialog';
import { Icon } from './Icon';

export function DesktopPrompts() {
  useLocale();
  const [prompt, setPrompt] = useState<DesktopPrompt | null>(null);

  useEffect(() => {
    const bridge = window.desktop?.prompts;
    if (!bridge) return;
    let alive = true;
    const off = bridge.subscribe((p) => alive && setPrompt(p));
    bridge
      .ready()
      .then((p) => alive && p && setPrompt(p))
      .catch(() => {});
    return () => {
      alive = false;
      off();
    };
  }, []);

  if (!prompt) return null;
  const close = () => setPrompt(null);

  if (prompt.kind === 'ready') {
    return (
      <Dialog title={t('desk.readyTitle')} onClose={close}>
        <div className="desk-prompt">
          <span className="desk-prompt-icon ok" aria-hidden="true">
            <Icon name="download" />
          </span>
          <p className="confirm-text">{t('desk.readyText', { version: prompt.version })}</p>
        </div>
        <div className="actions">
          <button onClick={close}>{t('desk.later')}</button>
          <button
            className="primary"
            autoFocus
            onClick={() => {
              close();
              void window.desktop?.updates?.install();
            }}
          >
            {t('desk.restart')}
          </button>
        </div>
      </Dialog>
    );
  }

  if (prompt.kind === 'available') {
    return (
      <Dialog title={t('desk.availableTitle')} onClose={close}>
        <div className="desk-prompt">
          <span className="desk-prompt-icon ok" aria-hidden="true">
            <Icon name="download" />
          </span>
          <p className="confirm-text">{t('desk.availableText', { version: prompt.version })}</p>
        </div>
        <div className="actions">
          <button onClick={close}>{t('desk.later')}</button>
          <button
            className="primary"
            autoFocus
            onClick={() => {
              window.open(prompt.url, '_blank', 'noopener');
              close();
            }}
          >
            {t('desk.download')}
          </button>
        </div>
      </Dialog>
    );
  }

  if (prompt.kind === 'latest') {
    return (
      <Dialog title={t('desk.latestTitle')} onClose={close}>
        <div className="desk-prompt">
          <span className="desk-prompt-icon ok" aria-hidden="true">
            <Icon name="check" />
          </span>
          <p className="confirm-text">{t('desk.latestText', { version: prompt.version })}</p>
        </div>
        <div className="actions">
          <button className="primary" autoFocus onClick={close}>
            OK
          </button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title={t('desk.errorTitle')} onClose={close}>
      <div className="desk-prompt">
        <span className="desk-prompt-icon warn" aria-hidden="true">
          <Icon name="alert" />
        </span>
        <div>
          <p className="confirm-text">{t('desk.errorText')}</p>
          {prompt.error && <p className="gh-note desk-prompt-detail">{prompt.error}</p>}
        </div>
      </div>
      <div className="actions">
        <button className="primary" autoFocus onClick={close}>
          OK
        </button>
      </div>
    </Dialog>
  );
}
