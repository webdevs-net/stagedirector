import { LocalTime } from "./LocalTime";

export type StepState = "done" | "now" | "later";

/** The three steps of a content push, with where the person is. Server-rendered; no state of its own. */
export function ContentStepper({ steps }: { steps: { label: string; state: StepState; detail?: string; at?: string | null }[] }) {
  return (
    <ol aria-label="Steps" className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
      {steps.map((s, i) => (
        <li key={s.label} aria-current={s.state === "now" ? "step" : undefined}
          className={`flex flex-col gap-1 rounded-xl px-4 py-3.5 ${s.state === "done" ? "bg-teal-soft" : s.state === "now" ? "border border-blue bg-blue-soft" : "bg-chip"}`}>
          <span className={`text-[13px] font-semibold ${s.state === "done" ? "text-teal-ink" : s.state === "now" ? "text-blue-ink" : "text-muted"}`}>
            Step {i + 1} · {s.state === "done" ? "done" : s.state === "now" ? "now" : "next"}
          </span>
          <span className={`font-semibold ${s.state === "later" ? "text-muted" : ""}`}>{s.label}</span>
          {s.detail || s.at ? <span className="text-[15px] text-muted">{s.detail}{s.detail && s.at ? " " : ""}{s.at ? <LocalTime value={s.at} /> : null}</span> : null}
        </li>
      ))}
    </ol>
  );
}
