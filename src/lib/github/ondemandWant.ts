// Event-driven on-demand runners. The launcher (engine/runner/ondemand) used to notice a queued job only on its
// next tick, up to a minute later, and each job's runner then took ~40 s to come online: a two-job run (Check
// rules on sd-gate, then the stage's own runner) waited 1.5 to 3 minutes before any work. Now, when the dashboard
// itself starts a run it tells the launcher at once which runners the run will need, and the launcher starts
// them right away (the second one warms up while the first job runs). Opening a project page can ask for a
// short pre-warm, which the launcher honours only for repos its config lists under "prewarm".
//
// Handshake: a launcher that understands wants adds two keys to its heartbeat (~/.stagedirector/ondemand.json):
//   "wants": "<absolute dir>"   where to write   <owner>~<repo>.json
//   "kick":  "gui/<uid>/<launchd label>"   `launchctl kickstart` target, so the want is read now, not next tick
// An older launcher (no such keys), a stale heartbeat or a repo it does not serve: nothing is written.
import "server-only";
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { ProjectConfig } from "@/lib/types";
import { onDemandFile, onDemandLabels } from "./ondemand";

export type WantReason = "dispatch" | "prewarm";

/** How long a want stays open: a dispatch covers the whole run's queue; a pre-warm idles out quickly. */
export const WANT_MS: Record<WantReason, number> = { dispatch: 10 * 60_000, prewarm: 3 * 60_000 };
/** At most one pre-warm per project in this window (page opens and focus events are frequent). */
const PREWARM_EVERY_MS = 3 * 60_000;

export interface Handshake {
  dir: string;
  kick: string | null;
  labels: string[];
}

/** Pure: the launcher's want dir, kick target and served labels for `repo`, or null (old/stale launcher, repo not served). */
export function wantHandshake(text: string | null, repo: string, now = Date.now()): Handshake | null {
  const labels = onDemandLabels(text, repo, now);
  if (!labels.length || !text) return null;
  let o: { wants?: unknown; kick?: unknown };
  try {
    o = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof o.wants !== "string" || !isAbsolute(o.wants)) return null;
  const kick = typeof o.kick === "string" && /^gui\/\d+\/[A-Za-z0-9._-]+$/.test(o.kick) ? o.kick : null;
  return { dir: o.wants, kick, labels };
}

/** Pure: the runner labels a run of `action` on `stageId` will ask for, in job order (Check rules first). */
export function runLabels(config: ProjectConfig, stageId: string): string[] {
  const out: string[] = [];
  if (config.gateRunner !== "github") out.push("sd-gate");
  const r = config.stages.find((s) => s.id === stageId)?.runner;
  if (r && r !== "github" && !out.includes(r)) out.push(r);
  return out;
}

/** Pure: every self-hosted label the project's runs use (for a pre-warm on page open). */
export function projectLabels(config: ProjectConfig): string[] {
  return [...new Set(config.stages.flatMap((s) => runLabels(config, s.id)))];
}

/** Pure: the want file's body. Labels the launcher does not serve are dropped (case ignored). */
export function wantBody(repo: string, labels: string[], served: string[], reason: WantReason, now = Date.now()) {
  const keep = labels.filter((l) => served.some((s) => s.toLowerCase() === l.toLowerCase()));
  return keep.length
    ? { version: 1, repo, labels: keep, reason, at: new Date(now).toISOString(), until: new Date(now + WANT_MS[reason]).toISOString() }
    : null;
}

function readHeartbeat(): string | null {
  const f = onDemandFile();
  if (!f) return null;
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
}

/** Tell the launcher this run needs these runners now. Never throws; false when nothing was asked. */
export function wantRunners(repo: string, labels: string[], reason: WantReason): boolean {
  try {
    const hs = wantHandshake(readHeartbeat(), repo);
    if (!hs) return false;
    const body = wantBody(repo, labels, hs.labels, reason);
    if (!body) return false;
    mkdirSync(hs.dir, { recursive: true, mode: 0o700 });
    const file = join(hs.dir, `${repo.replace("/", "~")}.json`);
    // A pre-warm never replaces an open dispatch want (that one starts the run's runners).
    if (reason === "prewarm") {
      try {
        const cur = JSON.parse(readFileSync(file, "utf8")) as { reason?: string; until?: string };
        if (cur.reason === "dispatch" && Date.parse(cur.until ?? "") > Date.now()) return false;
      } catch {
        /* none yet */
      }
    }
    writeFileSync(`${file}.tmp`, JSON.stringify(body), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
    if (hs.kick) execFile("/bin/launchctl", ["kickstart", hs.kick], { timeout: 5000 }, () => {});
    return true;
  } catch {
    return false;
  }
}

const g = globalThis as unknown as { __sdPrewarm?: Map<string, number> };
const lastPrewarm = (g.__sdPrewarm ??= new Map<string, number>());

/** A project page was opened or focused: ask for a short pre-warm of its runners, at most every 3 minutes. */
export async function warmRunners(repo: string, config: ProjectConfig): Promise<void> {
  const k = repo.toLowerCase();
  const now = Date.now();
  if (now - (lastPrewarm.get(k) ?? 0) < PREWARM_EVERY_MS) return;
  lastPrewarm.set(k, now);
  wantRunners(repo, projectLabels(config), "prewarm");
}
