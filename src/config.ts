declare const __APP_VERSION__: string;

export const APP_NAME = 'Passtuck';

export const AUTO_LOCK_MS = 5 * 60_000;

export const CLIPBOARD_CLEAR_MS = 30_000;

export const MIN_MASTER_PASSWORD = 12;

export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
