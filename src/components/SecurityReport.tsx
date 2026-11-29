import { aad, decryptJSON, TEMPLATES, type ItemMeta, type ItemSecret } from '../core/index.js';
import { useEffect, useMemo, useState } from 'react';
import { api, errorMessage } from '../api';
import { t, tp, type Key } from '../i18n';
import type { Session } from '../session';
import type { OrgState } from '../workspace';
import { CollectionView, type Entry } from './CollectionView';
import { Icon, type IconName } from './Icon';
import { passwordStrength } from './StrengthMeter';

type Issue = 'breached' | 'weak' | 'reused' | 'old' | 'rotate';

const ISSUES: { id: Issue; icon: IconName }[] = [
  { id: 'breached', icon: 'alert' },
  { id: 'weak', icon: 'key' },
  { id: 'reused', icon: 'copy' },
  { id: 'rotate', icon: 'refresh' },
  { id: 'old', icon: 'clock' },
];

const OLD_DAYS = 365;

interface Checked {
  entry: Entry;
  issues: Set<Issue>;
  breachCount: number;
  reuseCount: number;
}

async function sha1(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function SecurityReport(props: {
  session: Session;
  state: OrgState;
  onBack: () => void;
  onCopy: (text: string, label: string) => void;
  favorites: Set<string>;
  onToggleFavorite: (itemId: string) => void;
  onTag: (tag: string) => void;
  onOpen: (projectId: string, itemId: string, edit: boolean) => void;
  onRotationOk: (entry: Entry) => Promise<boolean>;
}) {
  const { session, state } = props;
  const [checked, setChecked] = useState<Checked[] | null>(null);
  const [total, setTotal] = useState(0);
  const [filter, setFilter] = useState<Issue | 'all'>('all');
  const [breach, setBreach] = useState<{ done: number; total: number; failed: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    let alive = true;
    setChecked(null);
    setBreach(null);
    setError(null);
    (async () => {
      const { items } = await api.vaultDump(session.token, state.org.id, 'audit');
      const rows: { entry: Entry; passwords: string[] }[] = [];
      for (const r of items) {
        const project = state.projects.find((p) => p.id === r.projectId);
        if (!project?.key) continue;
        try {
          const meta = await decryptJSON<ItemMeta>(project.key.key, r.meta, aad.itemMeta(r.id));
          const secret = await decryptJSON<ItemSecret>(project.key.key, r.secret, aad.itemSecret(r.id));
          const keys = TEMPLATES[meta.type].fields.filter((f) => f.kind === 'password').map((f) => f.key);
          const passwords = keys.map((k) => secret.fields[k] ?? '').filter(Boolean);
          rows.push({ entry: { item: { id: r.id, meta, rotateAfter: r.rotateAfter, createdAt: r.createdAt, updatedAt: r.updatedAt }, project }, passwords });
        } catch {}
      }
      const usage = new Map<string, number>();
      for (const r of rows) for (const p of new Set(r.passwords)) usage.set(p, (usage.get(p) ?? 0) + 1);
      const now = Date.now();
      const result: Checked[] = rows.map((r) => {
        const issues = new Set<Issue>();
        if (r.passwords.some((p) => passwordStrength(p) === 'weak')) issues.add('weak');
        const reuse = Math.max(0, ...r.passwords.map((p) => usage.get(p) ?? 0));
        if (reuse > 1) issues.add('reused');
        if (r.entry.item.rotateAfter) issues.add('rotate');
        if (r.passwords.length && now - new Date(r.entry.item.updatedAt).getTime() > OLD_DAYS * 86400_000) issues.add('old');
        return { entry: r.entry, issues, breachCount: 0, reuseCount: reuse };
      });
      if (!alive) return;
      setTotal(rows.filter((r) => r.passwords.length).length);
      setChecked(result);

      const hashes = new Map<string, string>();
      for (const p of usage.keys()) hashes.set(p, await sha1(p));
      const prefixes = [...new Set([...hashes.values()].map((h) => h.slice(0, 5)))];
      const found = new Map<string, number>();
      let done = 0;
      let failed = false;
      setBreach({ done, total: prefixes.length, failed });
      const queue = [...prefixes];
      const worker = async () => {
        while (alive && queue.length) {
          const prefix = queue.shift()!;
          try {
            const body = await api.breachRange(session.token, prefix);
            for (const line of body.split('\n')) {
              const [suffix, count] = line.trim().split(':');
              const n = Number(count);
              if (suffix && n > 0) found.set(prefix + suffix.toUpperCase(), n);
            }
          } catch {
            failed = true;
          }
          done++;
          if (alive) setBreach({ done, total: prefixes.length, failed });
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (!alive) return;
      const rowsByItem = new Map(rows.map((r) => [r.entry.item.id, r.passwords]));
      setChecked((prev) =>
        (prev ?? []).map((c) => {
          const count = Math.max(0, ...(rowsByItem.get(c.entry.item.id) ?? []).map((p) => found.get(hashes.get(p)!) ?? 0));
          if (!count) return c;
          return { ...c, issues: new Set([...c.issues, 'breached' as Issue]), breachCount: count };
        }),
      );
    })().catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [state.org.id, run]);

  const counts = useMemo(() => {
    const m = new Map<Issue | 'all', number>();
    for (const c of checked ?? []) {
      if (c.issues.size) m.set('all', (m.get('all') ?? 0) + 1);
      for (const i of c.issues) m.set(i, (m.get(i) ?? 0) + 1);
    }
    return m;
  }, [checked]);

  const order = (c: Checked) => ISSUES.findIndex((i) => c.issues.has(i.id));
  const entries: Entry[] | null = checked
    ? checked
        .filter((c) => c.issues.size && (filter === 'all' || c.issues.has(filter)))
        .sort((a, b) => order(a) - order(b))
        .map((c) => ({
          ...c.entry,
          aside: (
            <span className="issue-dots">
              {ISSUES.filter((i) => c.issues.has(i.id)).map((i) => (
                <span key={i.id} className={`issue-dot ${i.id}`} title={t(`rep.${i.id}` as Key)}>
                  <Icon name={i.icon} size={12} />
                </span>
              ))}
            </span>
          ),
          notice: (
            <div className="issue-list">
              {ISSUES.filter((i) => c.issues.has(i.id) && i.id !== 'rotate').map((i) => (
                <div key={i.id} className={`callout ${i.id === 'breached' || i.id === 'rotate' ? 'danger' : 'warn'}`}>
                  <Icon name={i.icon} />
                  <span>
                    <b>{t(`rep.${i.id}` as Key)}.</b>{' '}
                    {i.id === 'breached'
                      ? tp('rep.breachedText', c.breachCount, { count: c.breachCount.toLocaleString() })
                      : i.id === 'reused'
                        ? tp('rep.reusedText', c.reuseCount - 1)
                        : t(`rep.${i.id}Text` as Key)}
                  </span>
                </div>
              ))}
            </div>
          ),
        }))
    : null;

  const scanning = breach && breach.done < breach.total;
  const subtitle = !checked
    ? t('rep.loading')
    : scanning
      ? t('rep.scanning', { done: breach!.done, total: breach!.total })
      : tp('rep.checked', total);

  const head = (
    <>
      {error && <p className="error">{error}</p>}
      {breach?.failed && !scanning && <p className="note small">{t('rep.breachFailed')}</p>}
      {checked && (
        <div className="rep-filters" role="tablist">
          {(['all', ...ISSUES.map((i) => i.id)] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              className={`chip${filter === id ? ' on' : ''}`}
              onClick={() => setFilter(id)}
            >
              {t(`rep.f.${id}` as Key)}
              <span className="chip-count">{counts.get(id) ?? 0}</span>
            </button>
          ))}
          {!scanning && (
            <button type="button" className="icon-btn" title={t('rep.rerun')} aria-label={t('rep.rerun')} onClick={() => setRun((n) => n + 1)}>
              <Icon name="refresh" size={15} />
            </button>
          )}
        </div>
      )}
      {scanning && (
        <div className="imp-progress rep-progress" aria-live="polite">
          <span style={{ width: `${Math.round((breach!.done / Math.max(1, breach!.total)) * 100)}%` }} />
        </div>
      )}
    </>
  );

  return (
    <CollectionView
      {...props}
      onRotationOk={async (entry) => {
        if (!(await props.onRotationOk(entry))) return;
        setChecked((prev) =>
          (prev ?? []).map((c) => {
            if (c.entry.item.id !== entry.item.id) return c;
            const issues = new Set(c.issues);
            issues.delete('rotate');
            return { ...c, issues, entry: { ...c.entry, item: { ...c.entry.item, rotateAfter: null } } };
          }),
        );
      }}
      title={t('rep.title')}
      subtitle={subtitle}
      icon="shield"
      entries={entries}
      head={head}
      emptyTitle={checked && !scanning ? t('rep.clean') : t('rep.loading')}
      emptyText={checked && !scanning ? t('rep.cleanText') : undefined}
    />
  );
}
