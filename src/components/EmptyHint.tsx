import { Icon, type IconName } from './Icon';

export function CurlArrow() {
  return (
    <svg className="curl-arrow" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <path
        className="curl-line"
        pathLength={1}
        d="M10 112C38 114 64 104 64 84C64 66 40 64 40 80C40 98 78 96 92 68C100 52 104 36 104 18"
      />
      <path className="curl-head" d="M91 29 104 14 115 31" />
    </svg>
  );
}

export function EmptyHint({
  icon,
  title,
  text,
  hint,
  arrow,
  className = '',
}: {
  icon: IconName;
  title: string;
  text: string;
  hint?: string;
  arrow?: 'up' | 'down';
  className?: string;
}) {
  return (
    <div className={`m-empty${arrow ? ` arrow-${arrow}` : ''} ${className}`}>
      {arrow && (
        <span className="m-empty-arrow">
          <CurlArrow />
          {hint && <span className="m-empty-hint">{hint}</span>}
        </span>
      )}
      <div className="m-empty-art" aria-hidden="true">
        <i className="m-empty-glow" />
        <i className="m-empty-card back" />
        <i className="m-empty-card mid" />
        <span className="m-empty-tile">
          <Icon name={icon} size={34} />
        </span>
      </div>
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}
