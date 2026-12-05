import { useI18n } from '../i18n/index.js';
import { withDays } from '../lib/expiry.js';

export const DURATIONS = ['unlimited', '7', '30', '90', 'date'] as const;

interface Props {
  choice: string;
  date: string;
  onChange(choice: string, date: string): void;
}

export function ExpiryPicker({ choice, date, onChange }: Props) {
  const { t } = useI18n();
  const label = (value: string) => {
    if (value === 'unlimited') return t('grantUnlimited');
    if (value === 'date') return t('grantUntilDate');
    return t('grantDays', { days: value });
  };
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return (
    <span className="row">
      <select aria-label={t('inviteDuration')} value={choice} onChange={(e) => onChange(e.target.value, date)}>
        {withDays(DURATIONS, choice).map((value) => <option key={value} value={value}>{label(value)}</option>)}
      </select>
      {choice === 'date' && (
        <input type="date" required min={tomorrow} value={date} onChange={(e) => onChange(choice, e.target.value)} />
      )}
    </span>
  );
}
