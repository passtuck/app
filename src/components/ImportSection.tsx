import { useRef, useState, type DragEvent } from 'react';
import { importFile, ImportError, type ImportResult } from '../core/index.js';
import { errorMessage } from '../api';
import { t, tp, type Key } from '../i18n';
import type { Session } from '../session';
import { can, canIn, createClient, createProjectWithKey, importIntoProject, type OrgState } from '../workspace';
import { Icon, type IconName } from './Icon';
import { Select } from './Select';

const SOURCES: Record<string, string> = {
  bitwarden: 'Bitwarden',
  '1password': '1Password',
  lastpass: 'LastPass',
  chrome: 'Chrome / Edge / Brave',
  firefox: 'Firefox',
  proton: 'Proton Pass',
  keepass: 'KeePass / KeePassXC',
  dashlane: 'Dashlane',
  passtuck: 'Passtuck',
  csv: 'CSV',
};

type Target = 'structure' | 'new' | 'existing';

export function ImportSection({
  session,
  state,
  onDone,
}: {
  session: Session;
  state: OrgState;
  onDone: (count: number, projectId: string | null, pending?: boolean) => void;
}) {
  const canCreate = can(state.org, 'folders.create');
  const writable = state.projects.filter((p) => p.key && canIn(p, 'create'));
  const [result, setResult] = useState<ImportResult | null>(null);
  const [fileName, setFileName] = useState('');
  const [target, setTarget] = useState<Target>(canCreate ? 'structure' : 'existing');
  const [folderId, setFolderId] = useState(writable[0]?.id ?? '');
  const [newName, setNewName] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [locked, setLocked] = useState<File | null>(null);
  const [filePw, setFilePw] = useState('');
  const input = useRef<HTMLInputElement>(null);

  async function read(file: File | undefined, password?: string) {
    if (!file) return;
    setError(null);
    setResult(null);
    try {
      const r = await importFile(file.name, new Uint8Array(await file.arrayBuffer()), password);
      setLocked(null);
      setFilePw('');
      setResult(r);
      setFileName(file.name);
      setNewName(t('imp.defaultFolder', { source: SOURCES[r.source] ?? r.source }));
    } catch (e) {
      if (e instanceof ImportError && (e.code === 'password_required' || e.code === 'bad_password')) {
        setLocked(file);
        if (e.code === 'bad_password') setError(t('imp.err.bad_password'));
        return;
      }
      setError(e instanceof ImportError ? t(`imp.err.${e.code}` as Key) : errorMessage(e));
    }
  }

  const folders = result ? [...new Set(result.items.map((i) => i.folder ?? ''))] : [];
  const namedFolders = folders.filter(Boolean).length;
  const sourceName = result ? (SOURCES[result.source] ?? result.source) : '';
  const busy = progress !== null;

  async function run() {
    if (!result) return;
    setError(null);
    setProgress(0);
    let done = 0;
    let firstProject: string | null = null;
    let pending = false;
    const markPending = () => {
      pending = true;
    };
    const bump = (base: number) => (n: number) => setProgress(base + n);
    try {
      if (target === 'structure') {
        const groupId = folders.length > 1 ? await createClient(session, state, t('imp.groupName', { source: sourceName })) : null;
        for (const f of folders) {
          const items = result.items.filter((i) => (i.folder ?? '') === f);
          const name = f || (folders.length > 1 ? t('imp.noFolder') : t('imp.defaultFolder', { source: sourceName }));
          const p = await createProjectWithKey(session, state, groupId, name.slice(0, 100));
          firstProject ??= p.id;
          done += await importIntoProject(session, p.id, p.key, items, result.source, bump(done), markPending);
        }
      } else if (target === 'new') {
        const p = await createProjectWithKey(session, state, null, (newName.trim() || sourceName).slice(0, 100));
        firstProject = p.id;
        done = await importIntoProject(session, p.id, p.key, result.items, result.source, bump(0), markPending);
      } else {
        const p = state.projects.find((x) => x.id === folderId);
        if (!p?.key) return;
        firstProject = p.id;
        done = await importIntoProject(session, p.id, p.key, result.items, result.source, bump(0), markPending);
      }
      onDone(done, firstProject, pending);
    } catch (e) {
      setError(errorMessage(e));
      setProgress(null);
      if (done) onDone(done, firstProject);
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    read(e.dataTransfer.files[0]);
  };

  const targets: { id: Target; icon: IconName; title: string; hint: string; show: boolean }[] = [
    {
      id: 'structure',
      icon: 'group',
      title: t('imp.keepStructure'),
      hint: folders.length > 1 ? tp('imp.keepStructureHint', folders.length, { group: t('imp.groupName', { source: sourceName }) }) : t('imp.oneFolderHint'),
      show: canCreate,
    },
    { id: 'new', icon: 'plus', title: t('imp.newFolder'), hint: t('imp.newFolderHint'), show: canCreate },
    { id: 'existing', icon: 'folder', title: t('imp.existing'), hint: t('imp.existingHint'), show: writable.length > 0 },
  ];

  return (
    <div className="gh-stack">
      <p className="gh-note">{t('imp.intro')}</p>

      {!result && locked && (
        <form
          className="imp-file imp-locked"
          onSubmit={(e) => {
            e.preventDefault();
            read(locked, filePw);
          }}
        >
          <span className="unlock-icon">
            <Icon name="lock" size={16} />
          </span>
          <span className="imp-file-text">
            <span className="unlock-title">{locked.name}</span>
            <span className="gh-note">{t('imp.lockedHint')}</span>
            <input type="password" autoFocus autoComplete="off" placeholder={t('exp.filePassword')} value={filePw} onChange={(e) => setFilePw(e.target.value)} />
          </span>
          <span className="imp-locked-actions">
            <button type="submit" className="pill primary" disabled={!filePw}>
              {t('imp.unlockFile')}
            </button>
            <button type="button" className="pill" onClick={() => { setLocked(null); setError(null); }}>
              {t('common.cancel')}
            </button>
          </span>
        </form>
      )}

      {!result && !locked && (
        <>
          <div
            className={`drop-zone${drag ? ' over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
            onClick={() => input.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
          >
            <span className="drop-icon">
              <Icon name="upload" size={20} />
            </span>
            <span className="drop-title">{t('imp.drop')}</span>
            <span className="gh-note">{t('imp.formats')}</span>
          </div>
          <p className="gh-note">
            {t('imp.supported')} {Object.values(SOURCES).join(', ')}.
          </p>
          <p className="gh-note">{t('imp.howto')}</p>
        </>
      )}
      <input
        ref={input}
        type="file"
        hidden
        accept=".csv,.json,.1pux,.zip,text/csv,application/json"
        onChange={(e) => {
          read(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {result && (
        <>
          <div className="imp-file">
            <span className="unlock-icon">
              <Icon name="note" size={16} />
            </span>
            <span className="imp-file-text">
              <span className="unlock-title">{fileName}</span>
              <span className="gh-note">
                {[
                  sourceName,
                  tp('imp.entries', result.items.length),
                  namedFolders > 0 ? tp('imp.foldersCount', namedFolders) : null,
                  result.skipped > 0 ? t('imp.skipped', { count: result.skipped }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            <button type="button" className="pill" disabled={busy} onClick={() => input.current?.click()}>
              {t('imp.otherFile')}
            </button>
          </div>

          <h3 className="gh-subheading">{t('imp.where')}</h3>
          <div className="unlock-options imp-options" role="radiogroup">
            {targets
              .filter((o) => o.show)
              .map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={target === o.id}
                  className={`unlock-option${target === o.id ? ' active' : ''}`}
                  disabled={busy}
                  onClick={() => setTarget(o.id)}
                >
                  <span className="unlock-radio" aria-hidden="true" />
                  <span className="unlock-icon">
                    <Icon name={o.icon} size={16} />
                  </span>
                  <span className="unlock-text">
                    <span className="unlock-title">{o.title}</span>
                    <span className="gh-note">{o.hint}</span>
                  </span>
                </button>
              ))}
          </div>

          {target === 'new' && (
            <div className="gh-field narrow-field">
              <label htmlFor="imp-name" className="gh-label">
                {t('imp.folderName')}
              </label>
              <input id="imp-name" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={100} disabled={busy} />
            </div>
          )}
          {target === 'existing' && (
            <div className="gh-field narrow-field">
              <span className="gh-label">{t('imp.folder')}</span>
              <Select
                value={folderId}
                onChange={setFolderId}
                disabled={busy}
                ariaLabel={t('imp.folder')}
                options={writable.map((p) => ({ value: p.id, label: p.clientId ? `${state.clients.find((c) => c.id === p.clientId)?.name ?? ''} / ${p.name}` : p.name }))}
              />
            </div>
          )}

          {busy && (
            <div className="imp-progress" aria-live="polite">
              <span style={{ width: `${Math.round(((progress ?? 0) / result.items.length) * 100)}%` }} />
              <em>{t('imp.progress', { done: progress ?? 0, total: result.items.length })}</em>
            </div>
          )}

          <div className="imp-run">
            <button type="button" className="pill primary" disabled={busy || (target === 'existing' && !folderId)} onClick={run}>
              <Icon name="upload" size={15} /> {t('imp.run', { count: result.items.length })}
            </button>
            <span className="gh-note">{t('imp.safe')}</span>
          </div>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
