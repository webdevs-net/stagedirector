// Pure helpers for tools.contentDiff (engine/contract.md): split a command, read compare's JSON.

export interface ContentDiff {
  /** Row id -> type, for every row on the stage before live that live lacks or has differently. */
  rows: Record<string, string>;
  /** Row id -> what a person calls it ("Newest Gallery", "Women's Quarter (WomensQuarter.jpg)"), for the rows the script knows a title for. */
  titles: Record<string, string>;
  /** Rows by type ("photos", "galleries", "image-files", ...) plus "total", as the script counts them. */
  counts: Record<string, number>;
  /** Image files on live that still need work (e.g. the copyright written in). */
  filesNeed: number;
  /** When each side's fingerprint file was last updated (as the script prints it), or null. */
  stagingUpdated: string | null;
  liveUpdated: string | null;
}

/**
 * The argv of a tools.contentDiff command: words split on spaces, run without a shell from the project's
 * checkout. The first word must be a path inside the checkout (no leading "/", no ".."), so a command can
 * only start the project's own script. null = refused.
 */
export function commandArgv(cmd: string): string[] | null {
  const argv = cmd.trim().split(/\s+/).filter(Boolean);
  if (!argv.length) return null;
  const exe = argv[0];
  if (exe.startsWith("/") || exe.startsWith("~") || exe.split("/").includes("..") || !/^[A-Za-z0-9._/-]+$/.test(exe)) return null;
  if (!exe.includes("/")) argv[0] = `./${exe}`;
  return argv;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, 64) : typeof v === "number" && Number.isFinite(v) ? new Date(v * 1000).toISOString() : null);

/** One line of plain text, at most 200 characters (control characters dropped). */
export function cleanTitle(t: string): string {
  return t.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

/** compare's stdout -> ContentDiff, or null when it is not the expected JSON. */
export function parseContentDiff(stdout: string): ContentDiff | null {
  let j: unknown;
  try {
    j = JSON.parse(stdout.trim().split(/\r?\n/).pop() ?? "");
  } catch {
    return null;
  }
  const o = j as { rows?: unknown; titles?: unknown; counts?: unknown; files_need?: unknown; staging_updated?: unknown; live_updated?: unknown };
  if (!o || typeof o !== "object" || !o.rows || typeof o.rows !== "object" || Array.isArray(o.rows)) return null;
  const rows: Record<string, string> = {};
  for (const [id, t] of Object.entries(o.rows as Record<string, unknown>)) {
    if (/^[A-Za-z0-9_-]{1,40}$/.test(id)) rows[id] = typeof t === "string" && t ? t.slice(0, 40) : "row";
  }
  const counts: Record<string, number> = {};
  if (o.counts && typeof o.counts === "object" && !Array.isArray(o.counts)) {
    for (const [k, v] of Object.entries(o.counts as Record<string, unknown>)) if (/^[A-Za-z0-9 _-]{1,40}$/.test(k)) counts[k] = num(v);
  }
  const titles: Record<string, string> = {};
  if (o.titles && typeof o.titles === "object" && !Array.isArray(o.titles)) {
    for (const [id, t] of Object.entries(o.titles as Record<string, unknown>)) {
      const clean = typeof t === "string" ? cleanTitle(t) : "";
      if (clean && Object.hasOwn(rows, id)) titles[id] = clean;
    }
  }
  return { rows, titles, counts, filesNeed: num(o.files_need), stagingUpdated: str(o.staging_updated), liveUpdated: str(o.live_updated) };
}

/** The ids by type, ids in number order where they are numbers, types largest first. */
export function idsByType(rows: Record<string, string>): { type: string; ids: string[] }[] {
  const m = new Map<string, string[]>();
  for (const [id, t] of Object.entries(rows)) m.set(t, [...(m.get(t) ?? []), id]);
  const byId = (a: string, b: string) => (/^\d+$/.test(a) && /^\d+$/.test(b) ? Number(a) - Number(b) : a.localeCompare(b));
  return [...m.entries()].map(([type, ids]) => ({ type, ids: ids.sort(byId) })).sort((a, b) => b.ids.length - a.ids.length || a.type.localeCompare(b.type));
}

export interface DiffRow {
  id: string;
  /** The row's title, or null when neither the script nor the latest preview knows one. */
  title: string | null;
}

/**
 * The diff with every row the script left untitled named from `known` (the latest preview's titles), when known.
 * Only rows of the diff get a title, so the page receives the changed items' titles and nothing else.
 */
export function withKnownTitles(d: ContentDiff, known: Record<string, string>): ContentDiff {
  const titles = { ...d.titles };
  for (const id of Object.keys(d.rows)) {
    if (titles[id] || !Object.hasOwn(known, id) || typeof known[id] !== "string") continue;
    const t = cleanTitle(known[id]);
    if (t) titles[id] = t;
  }
  return { ...d, titles };
}

/** The rows by type, for people: titled rows first, by title; then the rest (title null: the page shows the id) by id. */
export function rowsByType(d: Pick<ContentDiff, "rows" | "titles">): { type: string; rows: DiffRow[] }[] {
  return idsByType(d.rows).map(({ type, ids }) => {
    const rows = ids.map((id) => ({ id, title: (Object.hasOwn(d.titles, id) && d.titles[id]) || null }));
    const titled = rows.filter((r) => r.title).sort((a, b) => a.title!.localeCompare(b.title!, "en", { sensitivity: "base" }));
    return { type, rows: [...titled, ...rows.filter((r) => !r.title)] };
  });
}
