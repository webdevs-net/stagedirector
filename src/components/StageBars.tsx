import type { ProjectView } from "@/lib/data";
import { barColors } from "./status";
import { commitLabel } from "@/lib/wording";

/** status.ts speaks in fixed hex; draw them with the theme tokens so dark mode works. */
const THEMED: Record<string, string> = {
  "#14a39d": "var(--teal-dot)",
  "#2563b8": "var(--blue)",
  "#d64545": "var(--red-dot)",
  "#e59a1a": "var(--amber-dot)",
  "#c8d3df": "var(--track)",
};

/** Hover text for one bar: "Beta · v1.4.0 · 41ab2c9". */
function stageTitle(p: ProjectView, i: number): string | undefined {
  const s = p.config.stages[i];
  if (!s) return undefined;
  const st = p.stages.find((x) => x.stageId === s.id);
  const label = commitLabel(st?.commit, st?.version);
  return label ? `${s.name} · ${label}` : s.name;
}

export function StageBars({ p, small = false }: { p: ProjectView; small?: boolean }) {
  const colors = barColors(p);
  return (
    <span className="flex gap-1.5" role="img" aria-label={`Stages: ${p.config.stages.map((s) => s.name).join(", ")}`}>
      {colors.map((c, i) => (
        <span key={i} title={stageTitle(p, i)} className={`${small ? "h-2 w-[22px]" : "h-2 w-7"} rounded-sm`} style={{ background: THEMED[c] ?? c }} />
      ))}
    </span>
  );
}
