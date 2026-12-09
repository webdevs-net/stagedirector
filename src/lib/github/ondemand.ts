import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { GhRunner } from "./runners";

// On-demand runners: a launcher on the runner machine starts a one-job runner only when a job is
// waiting, so between jobs nothing is registered on GitHub. Every tick it writes which labels it
// serves for which repo:
//   {"version":1,"updatedAt":"<ISO>","repos":{"owner/repo":["sd-gate","loquio-mac"]}}
// While that file is fresh, those labels count as online ("on demand"). A stale or missing file
// means the launcher is not running, and its labels count for nothing.

/** The launcher writes every ~60 s; older than this, it is taken to be stopped. */
export const ONDEMAND_FRESH_MS = 3 * 60_000;

export const ONDEMAND_NAME = "on demand";

/** STAGEDIRECTOR_ONDEMAND_FILE, else ~/.stagedirector/ondemand.json; null when set to "off" (tests). */
export function onDemandFile(): string | null {
  const v = process.env.STAGEDIRECTOR_ONDEMAND_FILE;
  if (v === "off") return null;
  return v || join(homedir(), ".stagedirector", "ondemand.json");
}

/** Pure: the labels the launcher serves for `repo` (case ignored), or [] when the file is stale, unknown or broken. */
export function onDemandLabels(text: string | null, repo: string, now = Date.now()): string[] {
  if (!text) return [];
  let f: unknown;
  try {
    f = JSON.parse(text);
  } catch {
    return [];
  }
  const o = f as { version?: unknown; updatedAt?: unknown; repos?: unknown };
  if (o?.version !== 1 || typeof o.updatedAt !== "string" || !o.repos || typeof o.repos !== "object") return [];
  const at = Date.parse(o.updatedAt);
  if (!Number.isFinite(at) || now - at > ONDEMAND_FRESH_MS || at - now > ONDEMAND_FRESH_MS) return [];
  const key = Object.keys(o.repos).find((k) => k.toLowerCase() === repo.toLowerCase());
  const labels = key ? (o.repos as Record<string, unknown>)[key] : null;
  return Array.isArray(labels) ? labels.filter((l): l is string => typeof l === "string" && l.trim() !== "").map((l) => l.trim()) : [];
}

/** Pure: one always-idle runner standing for the launcher's labels, or none. */
export function onDemandRunners(labels: string[]): GhRunner[] {
  return labels.length ? [{ name: ONDEMAND_NAME, status: "online", busy: false, labels: labels.map((name) => ({ name })) }] : [];
}

/** The on-demand runner for `repo` from the launcher's file. Never throws. */
export function readOnDemandRunners(repo: string, now = Date.now()): GhRunner[] {
  const file = onDemandFile();
  if (!file) return [];
  let text: string | null = null;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    text = null;
  }
  return onDemandRunners(onDemandLabels(text, repo, now));
}
