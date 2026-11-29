import { useContext, useEffect, useState } from 'react';
import { IconContext, iconDomain, loadIcon, resolvedIcons } from '../siteIcons';
import { Avatar } from './Icon';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    if (!ms) return setV(value);
    const t = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return ms ? v : value;
}

export function SiteIcon({
  name,
  url,
  size = 'md',
  debounceMs = 0,
}: {
  name: string;
  url: string;
  size?: 'sm' | 'md' | 'lg';
  debounceMs?: number;
}) {
  const { token } = useContext(IconContext);
  const domain = useDebounced(token ? iconDomain(url) : null, debounceMs);
  const [src, setSrc] = useState<string | null>(() => (domain ? (resolvedIcons.get(domain) ?? null) : null));

  useEffect(() => {
    if (!domain || !token) {
      setSrc(null);
      return;
    }
    let alive = true;
    setSrc(resolvedIcons.get(domain) ?? null);
    loadIcon(domain, token).then((u) => alive && setSrc(u));
    return () => {
      alive = false;
    };
  }, [domain, token]);

  if (!src) return <Avatar name={name} size={size} />;
  return (
    <span className={`avatar avatar-${size} site-icon`}>
      <img src={src} alt="" draggable={false} onError={() => setSrc(null)} />
    </span>
  );
}
