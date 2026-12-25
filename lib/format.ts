/**
 * `ACCEPTED_RISK` → `accepted risk`. The one place enum values are turned into prose, so
 * screen and report agree on how a status reads.
 */
export function humanize(value: string): string {
  return value.replace(/_/g, ' ').toLowerCase();
}

/**
 * Fixed three-letter months. `toLocaleDateString('en-GB', {month: 'short'})` renders
 * September as "Sept", which is four characters and breaks alignment against "Aug".
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-09-05` → `5 Sep 2026`. Accepts the string form Drizzle uses for `date` columns. */
export function formatIsoDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}
