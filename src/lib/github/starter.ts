import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import type { GhRunner } from "./runners";

// Press-to-start runners: a runner that must exist only while a job needs it, and that nothing may
// poll for. The owner lists, per repo and runner label, one local script on the dashboard's machine:
//   {"version":1,"repos":{"owner/repo":{"openbroom-mac":"/abs/path/to/start-runner.sh"}}}
// When a person presses a stage whose `runner:` label has a script, the dashboard starts the run and
// then runs that script once (detached, no arguments). The script is expected to wait for its job,
// run one single-use runner and exit. Nothing runs between presses.

export const STARTER_NAME = "starts when you press";

/** STAGEDIRECTOR_STARTERS_FILE, else ~/.stagedirector/starters.json; null when set to "off" (tests). */
export function startersFile(): string | null {
  const v = process.env.STAGEDIRECTOR_STARTERS_FILE;
  if (v === "off") return null;
  return v || join(homedir(), ".stagedirector", "starters.json");
}

/** Pure: label -> absolute script path for `repo` (case ignored); {} when the file is missing, broken or of another version. */
export function startersFor(text: string | null, repo: string): Record<string, string> {
  if (!text) return {};
  let f: unknown;
  try {
    f = JSON.parse(text);
  } catch {
    return {};
  }
  const o = f as { version?: unknown; repos?: unknown };
  if (o?.version !== 1 || !o.repos || typeof o.repos !== "object") return {};
  const key = Object.keys(o.repos).find((k) => k.toLowerCase() === repo.toLowerCase());
  const m = key ? (o.repos as Record<string, unknown>)[key] : null;
  if (!m || typeof m !== "object") return {};
  const out: Record<string, string> = {};
  for (const [label, script] of Object.entries(m as Record<string, unknown>)) {
    if (typeof script === "string" && isAbsolute(script) && label.trim()) out[label.trim()] = script;
  }
  return out;
}

function readStarters(repo: string): Record<string, string> {
  const file = startersFile();
  if (!file) return {};
  try {
    return startersFor(readFileSync(file, "utf8"), repo);
  } catch {
    return {};
  }
}

/** Pure: one always-idle runner standing for the labels that have a press-to-start script, or none. */
export function starterRunners(labels: string[]): GhRunner[] {
  return labels.length ? [{ name: STARTER_NAME, status: "online", busy: false, labels: labels.map((name) => ({ name })) }] : [];
}

/** The press-to-start labels of `repo` as one idle runner, so the runner check stays green. Never throws. */
export function readStarterRunners(repo: string): GhRunner[] {
  return starterRunners(Object.keys(readStarters(repo)));
}

/** Run the label's start script once, detached. Returns false when there is none. Never throws. */
export function launchStarter(repo: string, label: string | undefined): boolean {
  if (!label) return false;
  const key = Object.keys(readStarters(repo)).find((l) => l.toLowerCase() === label.toLowerCase());
  const script = key ? readStarters(repo)[key] : null;
  if (!script) return false;
  try {
    const child = spawn(script, [], { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}
