import { useState } from 'react';
import { t } from '../i18n';

export function ServerSetting() {
  const desktop = window.desktop!;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(desktop.apiBase);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    try {
      const url = new URL(value.trim());
      if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
        throw new Error(t('server.httpsRequired'));
      }
      await desktop.setApiBase(url.origin);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  if (!editing) {
    return (
      <p className="note server">
        {t('server.label')} <code>{desktop.apiBase}</code>{' '}
        <button type="button" className="link" onClick={() => setEditing(true)}>
          {t('server.change')}
        </button>
      </p>
    );
  }
  return (
    <div className="server-edit">
      <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://vault.example.com" />
      <button type="button" onClick={save}>
        {t('common.save')}
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
