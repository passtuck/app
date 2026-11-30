declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

export const APP_NAME = 'Passtuck';

export const SITE_URL = (import.meta.env.VITE_SITE_URL as string | undefined) ?? 'https://passtuck.com';

export const PRICING_URL = `${SITE_URL}/pricing`;

export const AUTO_LOCK_MS = 5 * 60_000;

export const CLIPBOARD_CLEAR_MS = 30_000;

export const MIN_MASTER_PASSWORD = 12;

export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

export const APP_COMMIT = typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : '';

export const APP_BUILD = APP_COMMIT ? `${APP_VERSION} (${APP_COMMIT})` : APP_VERSION;
