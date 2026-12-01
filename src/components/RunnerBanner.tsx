import type { GhRunner, ProjectRunners, RunnerHealth } from "@/lib/data";
import { Banner } from "./Banner";

export function sinceText(iso?: string | null): string {
  if (!iso) return "";
  return ` since ${new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}`;
}

/** Warns on the project page when a stage's runner is offline. */
export function RunnerBanner({ health, stages }: { health: Record<string, RunnerHealth>; stages: { name: string; runner?: string }[] }) {
  const down = Object.values(health).filter((h) => h.state === "offline");
  if (!down.length) return null;
  return (
    <>
      {down.map((h) => (
        <Banner
          key={h.label}
          kind="sync"
          title={
            h.names.length
              ? `The runner on ${h.label} is offline. Updates will wait until it's back.`
              : `No runner has the label “${h.label}”. Updates for it will wait in the queue until one is set up.`
          }
          detail={
            <>
              Affects {stages.filter((s) => s.runner === h.label).map((s) => s.name).join(", ")}{sinceText(h.offlineSince)}. Buttons for those stages will say so instead of starting.{" "}
              <a href="https://github.com/webdevs-net/stagedirector/blob/main/engine/runner/README.md#when-the-runner-is-offline" target="_blank" rel="noreferrer" className="font-medium text-blue-fg underline">How to bring it back</a>
            </>
          }
        />
      ))}
    </>
  );
}

const STATE_DOT: Record<string, string> = { online: "bg-teal", busy: "bg-blue", offline: "bg-amber" };

/**
 * Engines and servers: every self-hosted runner the projects have (name, online/offline,
 * labels) and plain warnings when a job would wait for a label no online runner carries,
 * or would go to GitHub's machines. Read-only.
 */
export function RunnersPanel({ reports, showProject = true }: { reports: ProjectRunners[]; showProject?: boolean }) {
  const byName = new Map<string, { r: GhRunner; usedBy: string[] }>();
  for (const p of reports) for (const r of p.runners ?? []) {
    const seen = byName.get(r.name);
    if (seen) seen.usedBy.push(p.name);
    else byName.set(r.name, { r, usedBy: [p.name] });
  }
  const hidden = reports.filter((p) => p.runners === null);
  const warnings = reports.flatMap((p) => p.warnings.map((w) => ({ ...w, project: p.name })));
  return (
    <div className="flex flex-col gap-2">
      {warnings.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label="Runner warnings">
          {warnings.map((w, i) => (
            <li key={i} role="alert" className="rounded-lg bg-amber-soft px-3.5 py-2.5 text-[15px]">
              {showProject && <span className="font-medium">{w.project}: </span>}
              {w.text}
            </li>
          ))}
        </ul>
      )}
      {byName.size > 0 ? (
        <ul className="flex flex-col gap-1.5" aria-label="Your runners">
          {[...byName.values()].map(({ r, usedBy }) => {
            const state = r.status === "online" ? (r.busy ? "busy" : "online") : "offline";
            const labels = r.labels.map((l) => l.name).filter((l) => l !== "self-hosted");
            return (
              <li key={r.name} className="flex flex-wrap items-center gap-2.5">
                <span aria-hidden="true" className={`h-3 w-3 shrink-0 rounded-full ${STATE_DOT[state]}`} />
                <span>
                  Runner <span className="font-medium">{r.name}</span> · {state}
                  {showProject ? ` · ${usedBy.join(", ")}` : ""}
                </span>
                <span className="flex flex-wrap gap-1">
                  {labels.map((l) => (
                    <span key={l} className="rounded-full bg-chip px-2 py-0.5 text-[13px] text-muted">{l}</span>
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        hidden.length < reports.length && <div>No self-hosted runners registered yet.</div>
      )}
      {hidden.length > 0 && (
        <div className="text-muted">
          GitHub would not list the runners of {hidden.map((p) => p.name).join(", ")} (the dashboard needs Administration: read on {hidden.length > 1 ? "those repos" : "that repo"}).
        </div>
      )}
    </div>
  );
}
