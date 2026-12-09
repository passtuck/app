import { describe, expect, it } from 'vitest';
import { parseRoute, routePath, type Route } from '../src/route.js';

describe('адреси застосунку', () => {
  it('розпізнає сторінки входу', () => {
    expect(parseRoute('/login')).toEqual({ kind: 'login' });
    expect(parseRoute('/signup/')).toEqual({ kind: 'signup' });
    expect(parseRoute('/recover')).toEqual({ kind: 'recover' });
  });

  it('розпізнає розділи сховища', () => {
    expect(parseRoute('/')).toEqual({ kind: 'home' });
    expect(parseRoute('/index.html')).toEqual({ kind: 'home' });
    expect(parseRoute('/folder/abc-1')).toEqual({ kind: 'project', id: 'abc-1', itemId: null });
    expect(parseRoute('/folder/abc/item/x1')).toEqual({ kind: 'project', id: 'abc', itemId: 'x1' });
    expect(parseRoute('/group/g1')).toEqual({ kind: 'group', id: 'g1' });
    expect(parseRoute('/settings/security')).toEqual({ kind: 'settings', section: 'security' });
    expect(parseRoute('/trash')).toEqual({ kind: 'trash' });
  });

  it('невідомі адреси дають 404', () => {
    expect(parseRoute('/settings/nope').kind).toBe('notFound');
    expect(parseRoute('/robots').kind).toBe('notFound');
    expect(parseRoute('/folder/a/b').kind).toBe('notFound');
  });

  it('шлях і розбір узгоджені', () => {
    const all: Route[] = [
      { kind: 'home' },
      { kind: 'login' },
      { kind: 'signup' },
      { kind: 'project', id: 'p1', itemId: 'i1' },
      { kind: 'group', id: 'g' },
      { kind: 'settings', section: 'import' },
      { kind: 'approvals' },
    ];
    for (const r of all) expect(parseRoute(routePath(r))).toEqual(r.kind === 'project' ? { ...r } : r);
  });
});
