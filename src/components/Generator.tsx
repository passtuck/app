import { DEFAULT_GENERATOR, generatePassword, type GeneratorOptions } from '../core/index.js';
import { useState } from 'react';
import { Icon } from './Icon';
import { t } from '../i18n';

const LABELS: [keyof Omit<GeneratorOptions, 'length'>, string][] = [
  ['lower', 'a–z'],
  ['upper', 'A–Z'],
  ['digits', '0–9'],
  ['symbols', '!@#'],
];

export function Generator({ onUse }: { onUse: (password: string) => void }) {
  const [opts, setOpts] = useState<GeneratorOptions>(DEFAULT_GENERATOR);
  const [value, setValue] = useState(() => generatePassword(DEFAULT_GENERATOR));

  function update(next: GeneratorOptions) {
    if (!LABELS.some(([k]) => next[k])) return;
    setOpts(next);
    setValue(generatePassword(next));
  }

  return (
    <div className="generator">
      <div className="gen-output">
        <code>{value}</code>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setValue(generatePassword(opts))}
          title={t('gen.regenerate')}
        >
          <Icon name="refresh" size={16} />
        </button>
      </div>
      <label className="gen-length">
        <span>
          {t('gen.length')} <b>{opts.length}</b>
        </span>
        <input
          type="range"
          min={8}
          max={64}
          value={opts.length}
          onChange={(e) => update({ ...opts, length: Number(e.target.value) })}
        />
      </label>
      <div className="gen-sets">
        {LABELS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`chip${opts[key] ? ' on' : ''}`}
            aria-pressed={opts[key]}
            onClick={() => update({ ...opts, [key]: !opts[key] })}
          >
            {label}
          </button>
        ))}
        <button type="button" className="primary pill gen-use" onClick={() => onUse(value)}>
          {t('gen.use')}
        </button>
      </div>
    </div>
  );
}
