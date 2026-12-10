import { t, type Key } from '../i18n';
import { Icon } from './Icon';

export type StrengthLevel = 'weak' | 'fair' | 'good';

const COMMON = [
  'password',
  'passw0rd',
  'qwerty',
  'qwertz',
  'azerty',
  'admin',
  'letmein',
  'welcome',
  'iloveyou',
  'monkey',
  'dragon',
  'master',
  'login',
  'secret',
  'пароль',
  'йцукен',
  'привет',
  'привіт',
  '123456',
  '123123',
  '111111',
  '000000',
  'abc123',
];

const SEQUENCES = ['abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '01234567890', 'йцукенгшщзхї', 'фівапролджє', 'абвгдеєжзиіїйклмнопрстуфхцчшщьюя'];

function poolSize(pw: string) {
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/[0-9]/.test(pw)) pool += 10;
  if (/[^A-Za-z0-9\sЀ-ӿ]/.test(pw)) pool += 33;
  if (/[Ѐ-ӿ]/.test(pw)) pool += 33;
  if (/\s/.test(pw)) pool += 1;
  return Math.max(pool, 1);
}

function patternChars(pw: string) {
  const low = pw.toLowerCase();
  let weak = 0;
  for (let i = 2; i < low.length; i++) {
    const a = low[i - 2]!;
    const b = low[i - 1]!;
    const c = low[i]!;
    if (a === b && b === c) weak++;
    else if (SEQUENCES.some((s) => s.includes(a + b + c) || s.includes(c + b + a))) weak++;
  }
  return weak;
}

export function passwordStrength(pw: string): StrengthLevel | null {
  if (!pw) return null;
  const low = pw.toLowerCase();
  const effective = Math.max(1, pw.length - patternChars(pw) - (COMMON.some((w) => low.includes(w)) ? 6 : 0));
  const unique = new Set(pw).size;
  let bits = effective * Math.log2(poolSize(pw));
  if (unique < pw.length / 2) bits *= 0.7;
  if (pw.length < 8) bits = Math.min(bits, 30);
  if (bits < 45) return 'weak';
  if (bits < 70) return 'fair';
  return 'good';
}

export function StrengthBadge({ level }: { level: StrengthLevel | null | undefined }) {
  if (!level) return null;
  return (
    <span className={`strength-badge ${level}`} title={`${t('strength.title')}: ${t(`strength.${level}` as Key)}`} aria-label={t(`strength.${level}` as Key)}>
      <Icon name={level === 'weak' ? 'alert' : 'shield'} size={16} />
    </span>
  );
}

export function StrengthMeter({ value }: { value: string }) {
  const level = passwordStrength(value);
  if (!level) return null;
  const score = level === 'weak' ? 1 : level === 'fair' ? 2 : 3;
  return (
    <div className={`strength ${level}`} aria-live="polite">
      <span className="strength-bars" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <span key={n} className={n <= score ? 'on' : ''} />
        ))}
      </span>
      <span className="strength-label">{t(`strength.${level}` as Key)}</span>
    </div>
  );
}
