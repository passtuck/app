import type { CSSProperties } from 'react';

const WIDTHS = [62, 48, 74, 55, 68, 44, 58];

export function SkeletonRows({ count = 4, card = false, compact = false }: { count?: number; card?: boolean; compact?: boolean }) {
  return (
    <div className={`sk-rows${card ? ' card-rows' : ''}${compact ? ' compact' : ''}`} aria-busy="true" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="sk-row" style={{ ['--d' as string]: i, ['--w' as string]: `${WIDTHS[i % WIDTHS.length]}%` } as CSSProperties}>
          <i className="sk sk-tile" />
          <span className="sk-lines">
            <i className="sk sk-line" />
            {!compact && <i className="sk sk-line short" />}
          </span>
        </div>
      ))}
    </div>
  );
}

export function VaultSkeleton() {
  return (
    <div className="sk-vault" aria-busy="true" aria-hidden="true">
      <i className="sk sk-search" />
      <div className="sk-head">
        <i className="sk sk-title" />
        <i className="sk sk-pill" />
      </div>
      <SkeletonRows count={4} card compact />
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="sk-page" aria-busy="true" aria-hidden="true">
      <div className="sk-page-head">
        <i className="sk sk-square" />
        <span className="sk-lines">
          <i className="sk sk-title" />
          <i className="sk sk-line short" />
        </span>
      </div>
      <i className="sk sk-search" />
      <SkeletonRows count={5} card />
    </div>
  );
}

export function AppSkeleton() {
  return (
    <div className="ws sk-app" aria-busy="true" aria-hidden="true">
      <aside className="sidebar">
        <div className="brand">
          <i className="sk sk-logo" />
        </div>
        <VaultSkeleton />
      </aside>
      <main className="main">
        <PageSkeleton />
      </main>
    </div>
  );
}
