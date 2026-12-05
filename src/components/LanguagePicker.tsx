import { isLocale, LOCALES, setLocale, t, useLocale } from '../i18n';
import { Select } from './Select';

const SHORT: Record<string, string> = { uk: 'UK', en: 'EN', ru: 'RU' };

export function LanguagePicker() {
  const locale = useLocale();
  return (
    <Select
      className="lang-select"
      popClassName="lang-pop"
      minWidth={0}
      align="end"
      value={locale}
      ariaLabel={t('set.language')}
      title={LOCALES.find((l) => l.id === locale)?.label}
      onChange={(v) => isLocale(v) && setLocale(v)}
      options={LOCALES.map((l) => ({ value: l.id, label: SHORT[l.id], text: l.label }))}
    />
  );
}
