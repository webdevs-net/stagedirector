/**
 * Push content (pages and posts, or any rows the site's scripts define) from staging to live, in two steps (engine/contract.md "tools.pushContent"):
 *
 *  1. Preview (`action: content-preview`): exports staging's content and dry-runs the import on live.
 *     The command prints marker lines the workflow keeps in the run's log:
 *       STAGEDIRECTOR_CONTENT_EXPORT=<path of the export file on the host>
 *       STAGEDIRECTOR_CONTENT_SHA=<sha256 of that file>
 *       STAGEDIRECTOR_CONTENT_ITEM=<kind>\t<id>\t<type>\t<title>   (one per row the import would touch or skip)
 *  2. Apply (`action: content-apply`): imports exactly that export into live. Only a code owner, only a
 *     person, only on a preview that passed, is recent, is the newest preview, and has not been applied.
 *     The command prints STAGEDIRECTOR_BACKUP=<path> and STAGEDIRECTOR_CONTENT_COUNTS=<k=n ...>.
 *
 * Pure helpers only: parsing the log and deciding whether a preview may be applied.
 */

export const CONTENT_KINDS = ["update", "create", "unpublish", "newer-here", "mismatch", "only-here", "missing-upload"] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

export const CONTENT_KIND_LABEL: Record<ContentKind, string> = {
  update: "Will be updated on live",
  create: "Will be created on live",
  "newer-here": "Skipped: changed on live after staging",
  unpublish: "Will unpublish on live (tick the ones you want)",
  mismatch: "Cannot be applied",
  "only-here": "Only on live (left alone)",
  "missing-upload": "Uploads staging uses that live lacks",
};

export interface ContentItem {
  kind: ContentKind;
  id: string;
  type: string;
  title: string;
  /** Why a row cannot be applied (kind `mismatch`), in the command's own words. */
  reason?: string;
}

export interface ContentPreview {
  export: string | null;
  sha: string | null;
  items: ContentItem[];
  counts: Record<ContentKind, number>;
  /** Set when the export holds nothing new: what "since" the command reported (a time, or its own words). */
  empty: string | null;
}

/** How long a preview stays good for an apply. Live content changes; an old dry run no longer describes it. */
export const PREVIEW_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const EXPORT = /STAGEDIRECTOR_CONTENT_EXPORT=(\S+)\s*$/;
const SHA = /STAGEDIRECTOR_CONTENT_SHA=([0-9a-f]{64})\s*$/;
const ITEM = /STAGEDIRECTOR_CONTENT_ITEM=([a-z-]+)\t([^\t]*)\t([^\t]*)\t?([^\t]*)\t?(.*)$/;
// Only a line that starts with the marker (after an optional log timestamp) is the command's report, as in the
// workflow's own `grep '^STAGEDIRECTOR_CONTENT_EMPTY='`. GitHub's log also echoes the workflow's script, where the
// marker sits mid-line (a grep pattern, a comment): that is never the note.
const EMPTY = /^\s*(?:\d{4}-\d\d-\d\dT[\d:.]+Z\s+)?STAGEDIRECTOR_CONTENT_EMPTY=(.*)$/;
/** The note as the workflow keeps it: only these characters, 80 at most (so the card and the gate agree). */
const emptyNote = (v: string) => v.replace(/[^A-Za-z0-9 :.+_/-]/g, "").slice(0, 80).trim();
/**
 * The old name `type-clash` meant "the same id is a different kind of content on live" (e.g. a form entry or an
 * attachment). Writing such a row would overwrite what live has under that id, so until a command prints the new
 * kinds it is shown as "Cannot be applied", never as a tickable row.
 */
const ALIAS: Record<string, string> = { "type-clash": "mismatch" };
const LEGACY_REASON = "The same id on live is a different kind of content, so writing this row would overwrite it.";
const SAFE_PATH = /^[A-Za-z0-9._~/@+-]+$/;

/** Pure: the preview a content-preview run's log shows (export, sha, rows). */
export function parseContentPreview(lines: string[]): ContentPreview {
  let exp: string | null = null;
  let sha: string | null = null;
  let empty: string | null = null;
  const items: ContentItem[] = [];
  for (const raw of lines) {
    const l = raw.replace(/\r$/, "");
    let m = EXPORT.exec(l);
    if (m && SAFE_PATH.test(m[1])) { exp = m[1]; continue; }
    m = SHA.exec(l);
    if (m) { sha = m[1]; continue; }
    m = EMPTY.exec(l);
    if (m) { empty = emptyNote(m[1]) || "the last push"; continue; }
    m = ITEM.exec(l);
    const kind = m ? ALIAS[m[1]] ?? m[1] : "";
    if (m && (CONTENT_KINDS as readonly string[]).includes(kind)) {
      const reason = m[5]?.trim() || (m![1] === "type-clash" ? LEGACY_REASON : "");
      items.push({ kind: kind as ContentKind, id: m[2].trim(), type: m[3].trim(), title: m[4].trim(), ...(reason ? { reason } : {}) });
    }
  }
  const counts = Object.fromEntries(CONTENT_KINDS.map((k) => [k, 0])) as Record<ContentKind, number>;
  for (const i of items) counts[i.kind]++;
  return { export: exp, sha, items, counts, empty };
}

/** What the dashboard knows about the preview an apply would use. */
export interface PreviewRef {
  runId: number;
  stageId: string;
  /** Run passed (the dry run finished and printed an export and its sha). */
  passed: boolean;
  /** When the preview run started (ISO). */
  at: string;
  export: string | null;
  sha: string | null;
  /** Is this the newest content-preview run on the stage? */
  newest: boolean;
  /** Has a content-apply run already used it (queued, running or passed)? */
  applied: boolean;
}

/** Pure: may this preview be applied now? null = yes, else the reason in plain words. */
export function previewProblem(p: PreviewRef | null | undefined, stageId: string, now = Date.now()): string | null {
  if (!p) return "Run a preview first; Apply only uses an export a preview showed";
  if (p.stageId !== stageId) return "That preview was for another stage";
  if (!p.passed) return "That preview did not finish; run it again";
  if (!p.export || !p.sha) return "That preview printed no export; run it again";
  if (!p.newest) return "A newer preview exists; look at that one first";
  if (p.applied) return "That preview was already applied; run a new preview";
  const t = Date.parse(p.at);
  if (!Number.isFinite(t) || now - t > PREVIEW_MAX_AGE_MS) return "That preview is more than a day old; run it again";
  return null;
}

/** Bots and the dashboard's own identities: never a person pressing Apply. */
export const isBot = (actor: string) => /\[bot\]$/i.test(actor) || actor === "auto" || actor === "github-actions";

/** Kinds a person can tick: rows Apply would write. Rows that unpublish on live are written only when ticked. */
export const SELECTABLE_KINDS: ContentKind[] = ["update", "create", "unpublish"];
const ID_OK = /^[A-Za-z0-9_-]{1,40}$/;
export const MAX_CONTENT_IDS = 5000;

/** Ticked by default: every update and create. Rows that would unpublish start unticked. */
export function defaultSelection(items: ContentItem[]): string[] {
  return items.filter((i) => i.kind === "update" || i.kind === "create").map((i) => i.id);
}

/**
 * The ids to send with an apply. Empty string = "no selection": the apply command then does what it always did
 * (every update and create, no type clash). Sent only when it differs from that default.
 * Throws a plain sentence when an id is not a row of the preview or the list is unusable.
 */
export function contentIdsToSend(selected: string[], items: ContentItem[]): string {
  const ids = [...new Set(selected)];
  if (!ids.length) throw new Error("Tick at least one row to apply");
  if (ids.length > MAX_CONTENT_IDS) throw new Error(`Too many rows ticked (over ${MAX_CONTENT_IDS}); apply in parts`);
  const known = new Set(items.filter((i) => SELECTABLE_KINDS.includes(i.kind)).map((i) => i.id));
  const bad = ids.find((id) => !ID_OK.test(id) || !known.has(id));
  if (bad) throw new Error(`Row ${bad} is not in the preview; run a new preview`);
  const def = defaultSelection(items);
  const same = ids.length === def.length && def.every((d) => ids.includes(d));
  return same ? "" : ids.join(",");
}

/** Ids of the chosen rows that unpublish on live (the apply command opts in to these, nothing else). */
export function clashIds(ids: string[], items: ContentItem[]): string[] {
  const clash = new Set(items.filter((i) => i.kind === "unpublish").map((i) => i.id));
  return ids.filter((id) => clash.has(id));
}

/** What the Overview card and the review page say about the latest preview. */
export type PreviewState = "none" | "running" | "stale" | "failed" | "empty" | "ready";

export interface PreviewFacts {
  /** The newest preview run on the live stage, or null. */
  preview: { passed: boolean; failed: boolean; at: string; commit: string; empty: string | null; applied: boolean } | null;
  /** A preview run is going or queued right now. */
  running: boolean;
  /** The commit live holds (a preview is only good for the live commit it was made at). */
  liveCommit: string | null;
  /** When the stage before live last finished a deploy (ISO), or null. */
  stagingDeployedAt: string | null;
}

/**
 * Is the latest preview usable? A preview is stale when staging was deployed after it started, when live moved on
 * (the gate needs the same commit), when it is over a day old, or when an apply already used it.
 */
export function previewState(f: PreviewFacts, now = Date.now()): PreviewState {
  if (f.running) return "running";
  const p = f.preview;
  if (!p) return "none";
  const at = Date.parse(p.at);
  const stale = p.applied || (f.liveCommit && p.commit !== f.liveCommit) || !Number.isFinite(at) || now - at > PREVIEW_MAX_AGE_MS || (f.stagingDeployedAt && Date.parse(f.stagingDeployedAt) > at);
  if (p.failed) return stale ? "stale" : "failed"; // a failed preview newer than the last deploy is not retried by itself
  if (stale) return "stale";
  if (!p.passed) return "running";
  return p.empty ? "empty" : "ready";
}

/** Id -> title of every titled row of a preview: names for "What differs now" when its script prints none. */
export function knownTitles(items: ContentItem[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of items) if (i.id && i.title && !Object.hasOwn(out, i.id)) out[i.id] = i.title;
  return out;
}

/** Rows a person may apply, by group. */
export function changeCount(items: ContentItem[]): number {
  return items.filter((i) => SELECTABLE_KINDS.includes(i.kind)).length;
}

/** What Apply wrote, from the apply run's log: counts, the backup, and the run's own record. */
export interface ApplyResult {
  backup: string | null;
  counts: string | null;
  /** The ids that were ticked, when the apply was a selection; null = the default (every update and create). */
  ticked: string[] | null;
}

export function parseApplyResult(lines: string[]): ApplyResult {
  let backup: string | null = null;
  let counts: string | null = null;
  let ticked: string[] | null = null;
  for (const raw of lines) {
    const l = raw.replace(/\r$/, "");
    let m = /ticked rows: ([A-Za-z0-9_,-]+)/.exec(l);
    if (m) ticked = m[1].split(",");
    m = /STAGEDIRECTOR_BACKUP=(\S+)\s*$/.exec(l);
    if (m) backup = m[1];
    m = /STAGEDIRECTOR_CONTENT_COUNTS=(.*)$/.exec(l);
    if (m) counts = m[1].trim();
  }
  return { backup, counts, ticked };
}

/** The rows an apply wrote: the ticked ids, or (no selection) every update and create of the preview. */
export function writtenRows(items: ContentItem[], ticked: string[] | null): ContentItem[] {
  return ticked ? items.filter((i) => ticked.includes(i.id) && SELECTABLE_KINDS.includes(i.kind)) : items.filter((i) => i.kind === "update" || i.kind === "create");
}

/**
 * Row types. `<type>` is free text from the site's scripts: WordPress pages and posts, or (Photosurgeon) attachment,
 * gallery, menu and image-files. The dashboard groups and counts by it and never decides anything from it.
 */
const TYPE_WORDS: Record<string, [string, string]> = {
  attachment: ["photo", "photos"],
  gallery: ["gallery", "galleries"],
  page: ["page", "pages"],
  post: ["post", "posts"],
  menu: ["menu", "menus"],
  "": ["row", "rows"],
};

/** "1 photo", "2,747 photos", "43 galleries"; a type it does not know is shown as written ("1 image-files"). */
export function typeCount(type: string, n: number): string {
  const w = TYPE_WORDS[type];
  return `${n.toLocaleString("en-US")} ${w ? w[n === 1 ? 0 : 1] : type}`;
}

/** A group's heading: "Photos", "Galleries", or the type as written. */
export function typeHeading(type: string): string {
  const w = TYPE_WORDS[type];
  return w ? w[1][0].toUpperCase() + w[1].slice(1) : type;
}

export interface TypeGroup<T extends { type: string } = ContentItem> { type: string; rows: T[] }

/** Rows grouped by type, largest group first (ties keep the preview's order). Ids stay strings: "0" is a row. */
export function groupByType<T extends { type: string }>(rows: T[]): TypeGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const g = groups.get(r.type);
    if (g) g.push(r); else groups.set(r.type, [r]);
  }
  return [...groups].map(([type, rs]) => ({ type, rows: rs })).sort((a, b) => b.rows.length - a.rows.length);
}

/** How many rows of each type a person may apply, largest first: what the Overview card counts. */
export function changeTypes(items: ContentItem[]): { type: string; n: number }[] {
  return groupByType(items.filter((i) => SELECTABLE_KINDS.includes(i.kind))).map((g) => ({ type: g.type, n: g.rows.length }));
}

/** A group larger than this starts folded on the review page. */
export const FOLD_GROUP_OVER = 50;
