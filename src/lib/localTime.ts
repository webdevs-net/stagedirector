/**
 * A time in the viewer's own time zone, in plain words: "2:06 PM" for today, "Dec 1, 2:06 PM" for another day.
 * Never a raw UTC string. `zone` and `locale` are for tests; the browser passes neither.
 * Anything that is not a time comes back as it was (a command may report "since the last push").
 */
export function formatLocal(value: string | number | null | undefined, now = Date.now(), zone?: string, locale = "en-US"): string {
  if (value === null || value === undefined || value === "") return "";
  const t = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(t)) return String(value).replace(/_/g, " ");
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: zone }).format(t);
  const day = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(ms);
  if (day(t) === day(now)) return time;
  const date = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: zone }).format(t);
  return `${date}, ${time}`;
}

/** "3 minutes ago", "2 hours ago", "yesterday"-style age for the card. */
export function ageText(value: string | number, now = Date.now()): string {
  const t = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(t)) return "";
  const m = Math.max(0, Math.floor((now - t) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} ${m === 1 ? "minute" : "minutes"} ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
}
