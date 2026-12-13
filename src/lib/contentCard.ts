import { ageText } from "./localTime";
import { typeCount, type PreviewState } from "./contentPush";

export interface CardFacts {
  state: PreviewState;
  /** Rows the preview would write (updates, creates, unpublishes). */
  changes: number;
  /** The same rows counted by type, largest first (from `changeTypes`). Absent = pages and posts. */
  types?: { type: string; n: number }[];
  unpublish: number;
  stagingName: string;
  liveName: string;
  /** When the latest preview started (ISO), or null. */
  at: string | null;
  /** From the empty export: since when there is nothing new. */
  emptySince: string | null;
  /** Code is waiting on staging too, so the review ends in "Put live with this content". */
  codeWaiting?: boolean;
}

/** Types shown by name on the card; the rest are summed as "N other rows". */
const CARD_TYPES = 4;

/** "4 pages and posts" when every row is a page or post, else "2,747 photos, 43 galleries, 1 menu, 1 image-files". */
export function changesText(n: number, types: { type: string; n: number }[] = []): string {
  if (types.every((t) => t.type === "page" || t.type === "post")) return `${n.toLocaleString("en-US")} ${n === 1 ? "page or post" : "pages and posts"}`;
  const shown = types.length > CARD_TYPES + 1 ? types.slice(0, CARD_TYPES) : types;
  const rest = types.slice(shown.length).reduce((a, t) => a + t.n, 0);
  return [...shown.map((t) => typeCount(t.type, t.n)), ...(rest ? [`${rest.toLocaleString("en-US")} other ${rest === 1 ? "row" : "rows"}`] : [])].join(", ");
}

/** The card's headline: how many rows changed on staging and not on live, or why that is not known yet. */
export function cardHeadline(f: CardFacts): string {
  const who = `${f.stagingName.toLowerCase()}, not on ${f.liveName.toLowerCase()}`;
  switch (f.state) {
    case "ready": return `${changesText(f.changes, f.types)} changed on ${who}`;
    case "empty": return `Nothing new on ${f.stagingName.toLowerCase()} since the last push`;
    case "running": return "Checking what changed on " + f.stagingName.toLowerCase();
    case "stale": return `${f.stagingName} changed since the last preview`;
    case "failed": return "The last preview did not finish";
    default: return "Not checked yet";
  }
}

/** What the button leads to, in one line. */
export function cardNext(f: CardFacts): string {
  return f.codeWaiting ? `Code is waiting on ${f.stagingName.toLowerCase()} too, so the review ends with Put live with this content (one run).` : `Code is already live, so the review ends with Apply: it writes only the ticked rows.`;
}

/** The line under the headline: age of the preview, and what the button will do. */
export function cardDetail(f: CardFacts, now = Date.now()): string {
  const when = f.at ? `Last preview ${ageText(f.at, now)}.` : "No preview yet.";
  switch (f.state) {
    case "ready": return `${when}${f.unpublish ? ` ${f.unpublish} of them would unpublish on ${f.liveName.toLowerCase()}.` : ""}`;
    case "empty": return when;
    case "running": return "A preview is running. The review page opens when you press the button and it has finished.";
    case "stale": return `${when} The button makes a fresh preview first, then opens the review.`;
    case "failed": return `${when} The button tries again.`;
    default: return "The button makes a preview first, then opens the review.";
  }
}
