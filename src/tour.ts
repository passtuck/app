const KEY = 'passtuck.tour';

export type SecurityTab = 'password' | 'unlock' | 'login' | 'recovery' | 'sessions';

let pendingTab: SecurityTab | null = null;

export function markTour(userId: string): void {
  try {
    localStorage.setItem(KEY, userId);
  } catch {}
}

export function tourPending(userId: string): boolean {
  try {
    return localStorage.getItem(KEY) === userId;
  } catch {
    return false;
  }
}

export function clearTour(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

export function startTour(): void {
  window.dispatchEvent(new Event('passtuck:tour'));
}

export function requestSecurityTab(tab: SecurityTab): void {
  pendingTab = tab;
  window.dispatchEvent(new CustomEvent<SecurityTab>('passtuck:security-tab', { detail: tab }));
}

export function peekSecurityTab(): SecurityTab | null {
  return pendingTab;
}

export function clearSecurityTab(): void {
  pendingTab = null;
}

export function requestTfaSetup(): void {
  window.dispatchEvent(new Event('passtuck:tfa-setup'));
}
