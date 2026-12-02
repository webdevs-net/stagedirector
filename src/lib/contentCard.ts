import { ageText } from "./localTime";
import type { PreviewState } from "./contentPush";

export interface CardFacts {
  state: PreviewState;
  /** Pages and posts the preview would write (updates, creates, unpublishes). */
  changes: number;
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

/** The card's headline: how many pages changed on staging and not on live, or why that is not known yet. */
export function cardHeadline(f: CardFacts): string {
  const n = f.changes;
  const who = `${f.stagingName.toLowerCase()}, not on ${f.liveName.toLowerCase()}`;
  switch (f.state) {
    case "ready": return `${n} ${n === 1 ? "page or post" : "pages and posts"} changed on ${who}`;
    case "empty": return `Nothing new on ${f.stagingName.toLowerCase()} since the last push`;
    case "running": return "Checking what changed on " + f.stagingName.toLowerCase();
    case "stale": return `${f.stagingName} changed since the last preview`;
    case "failed": return "The last preview did not finish";
    default: return "Not checked yet";
  }
}

/** What the button leads to, in one line. */
export function cardNext(f: CardFacts): string {
  return f.codeWaiting ? `Code is waiting on ${f.stagingName.toLowerCase()} too, so the review ends with Put live with this content (one run).` : `Code is already live, so the review ends with Apply: it writes only the ticked pages.`;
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
