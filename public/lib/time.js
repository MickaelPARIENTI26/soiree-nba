// Une date NBA (« 2026-12-25 ») est une étiquette, jamais un instant : elle n'est pas décalée.
// Seules les heures de coup d'envoi, en UTC, sont converties vers Jérusalem.

export const ZONE = 'Asia/Jerusalem';

const localFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

export function localParts(instant) {
  const p = Object.fromEntries(localFormat.formatToParts(instant).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), time: `${p.hour}:${p.minute}` };
}

const asUtc = (date) => new Date(`${date}T12:00:00Z`);

export function addDays(date, days) {
  const d = asUtc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const daysBetween = (from, to) => Math.round((asUtc(to) - asUtc(from)) / 86400000);

export function eveningDate(now) {
  const { date, hour } = localParts(now);
  return hour < 8 ? addDays(date, -1) : date;
}

export function formatTip(iso, nbaDate) {
  if (!iso) return { time: null, offset: 0 };
  const { date, time } = localParts(new Date(iso));
  return { time, offset: daysBetween(nbaDate, date) };
}

// De juillet à octobre, le calendrier suivant n'est pas toujours publié : on garde l'année en repli.
export function seasonCandidates(now) {
  const [year, month] = localParts(now).date.split('-').map(Number);
  if (month >= 11) return [year + 1];
  return month >= 7 ? [year + 1, year] : [year];
}

export const seasonLabel = (endYear) => `${endYear - 1}-${String(endYear % 100).padStart(2, '0')}`;

const show = (options) => {
  const format = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...options });
  return (date) => format.format(asUtc(date));
};
export const formatDate = show({ weekday: 'short', day: 'numeric', month: 'short' });
export const formatDateLong = show({ weekday: 'long', day: 'numeric', month: 'long' });
export const formatDateShort = show({ day: '2-digit', month: '2-digit' });

export function formatInstant(iso) {
  const { date, time } = localParts(new Date(iso));
  return `${formatDateShort(date)} à ${time}`;
}
