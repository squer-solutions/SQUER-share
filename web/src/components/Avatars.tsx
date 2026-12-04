import { avatarTone, initials } from '../lib/places.js';

/** Round initials of up to `max` people, then "+n". Each avatar carries the address as tooltip. */
export function Avatars({ emails, max = 3 }: { emails: readonly string[]; max?: number }) {
  const unique = [...new Set(emails)];
  const shown = unique.slice(0, max);
  const rest = unique.length - shown.length;
  if (unique.length === 0) return null;
  return (
    <span className="avatars">
      {shown.map((email) => <span key={email} className={`av tone${avatarTone(email)}`} title={email}>{initials(email)}</span>)}
      {rest > 0 && <span className="av more" title={unique.slice(max).join(', ')}>+{rest}</span>}
    </span>
  );
}
