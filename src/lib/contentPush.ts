/**
 * Push content (pages and posts) from staging to live, in two steps (engine/contract.md "tools.pushContent"):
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

export const CONTENT_KINDS = ["update", "create", "newer-here", "type-clash", "only-here", "missing-upload"] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

export const CONTENT_KIND_LABEL: Record<ContentKind, string> = {
  update: "Will be updated on live",
  create: "Will be created on live",
  "newer-here": "Skipped: changed on live after staging",
  "type-clash": "Same id, different type: would change what live shows (tick to apply)",
  "only-here": "Only on live (left alone)",
  "missing-upload": "Uploads staging uses that live lacks",
};

export interface ContentItem {
  kind: ContentKind;
  id: string;
  type: string;
  title: string;
}

export interface ContentPreview {
  export: string | null;
  sha: string | null;
  items: ContentItem[];
  counts: Record<ContentKind, number>;
}

/** How long a preview stays good for an apply. Live content changes; an old dry run no longer describes it. */
export const PREVIEW_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const EXPORT = /STAGEDIRECTOR_CONTENT_EXPORT=(\S+)\s*$/;
const SHA = /STAGEDIRECTOR_CONTENT_SHA=([0-9a-f]{64})\s*$/;
const ITEM = /STAGEDIRECTOR_CONTENT_ITEM=([a-z-]+)\t([^\t]*)\t([^\t]*)\t?(.*)$/;
const SAFE_PATH = /^[A-Za-z0-9._~/@+-]+$/;

/** Pure: the preview a content-preview run's log shows (export, sha, rows). */
export function parseContentPreview(lines: string[]): ContentPreview {
  let exp: string | null = null;
  let sha: string | null = null;
  const items: ContentItem[] = [];
  for (const raw of lines) {
    const l = raw.replace(/\r$/, "");
    let m = EXPORT.exec(l);
    if (m && SAFE_PATH.test(m[1])) { exp = m[1]; continue; }
    m = SHA.exec(l);
    if (m) { sha = m[1]; continue; }
    m = ITEM.exec(l);
    if (m && (CONTENT_KINDS as readonly string[]).includes(m[1])) {
      items.push({ kind: m[1] as ContentKind, id: m[2].trim(), type: m[3].trim(), title: m[4].trim() });
    }
  }
  const counts = Object.fromEntries(CONTENT_KINDS.map((k) => [k, 0])) as Record<ContentKind, number>;
  for (const i of items) counts[i.kind]++;
  return { export: exp, sha, items, counts };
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

/** Kinds a person can tick: rows Apply would write. Type clashes are never written unless ticked. */
export const SELECTABLE_KINDS: ContentKind[] = ["update", "create", "type-clash"];
const ID_OK = /^[A-Za-z0-9_-]{1,40}$/;
export const MAX_CONTENT_IDS = 5000;

/** Ticked by default: every update and create. Type clashes start unticked. */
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

/** Ids of the chosen rows that are type clashes (the apply command opts in to these, nothing else). */
export function clashIds(ids: string[], items: ContentItem[]): string[] {
  const clash = new Set(items.filter((i) => i.kind === "type-clash").map((i) => i.id));
  return ids.filter((id) => clash.has(id));
}
