"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { applyContentAction, putLiveWithContentAction } from "@/app/actions";
import { Button } from "./ui";
import { useRuns } from "./runs/RunsProvider";
import { contentBlock, contentMode, modeLine, describeBlockingRun, KIND_LABEL, PREVIEW_HELP, QUEUE_HELP, queuedTitle, whyCannotQueue, type ContentButton } from "@/lib/runBlock";
import { CONTENT_KINDS, CONTENT_KIND_LABEL, FOLD_GROUP_OVER, SELECTABLE_KINDS, clashIds, contentIdsToSend, defaultSelection, groupByType, typeCount, typeHeading, type ContentItem, type ContentKind } from "@/lib/contentPush";

/**
 * Push content: Preview (anyone who may change the project), then the rows of that preview with a tick on each
 * row Apply would write, then Apply / Put live (a code owner, on the preview shown, for the ticked rows only).
 * A run started here opens the same run window as every other run (progress, result, and the reason on failure).
 */
export function ContentPushButtons({ repo, stageId, previewRun, canApply, applyNote, changes, items, previewHeader, codeWaiting, approved, description, done = false }: { done?: boolean; description?: string; codeWaiting: boolean; approved: boolean; repo: string; stageId: string; previewRun: number | null; canApply: boolean; applyNote: string | null; changes: number; items: ContentItem[]; previewHeader: ReactNode }) {
  const { start, stop, runs, lineFor, refresh, adopt } = useRuns();
  const router = useRouter();
  const { active, waiting } = lineFor(repo);
  const [notice, setNotice] = useState<{ text: string; url?: string; linkLabel?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [sure, setSure] = useState(false);
  const [sureLive, setSureLive] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Ticks: updates and creates start ticked, type clashes start unticked. A new preview starts over.
  const [picked, setPicked] = useState<Set<string>>(() => new Set(defaultSelection(items)));
  useEffect(() => { setPicked(new Set(defaultSelection(items))); setSure(false); setSureLive(false); }, [previewRun]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // "started 3 minutes ago" stays true while the page sits open.
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const state = { working, canApply, applyNote, changes, hasPreview: !!previewRun, selected: picked.size, approved };
  const mode = contentMode(codeWaiting);
  const why = (b: ContentButton) => contentBlock(b, state);
  const off = (b: ContentButton) => !!why(b);
  const clashPicked = clashIds([...picked], items).length;

  const line = (key: string, lead: string, w: { text: string; url?: string; linkLabel?: string }) => (
    <p key={key} role="status" className="text-[15px] text-muted">
      <span className="font-medium text-ink">{lead}</span> {w.text}{" "}
      {w.url ? <a className="text-blue-fg underline" href={w.url} target="_blank" rel="noreferrer">{w.linkLabel}</a> : null}
    </p>
  );
  // A run going never turns a button off: a press waits in line behind it. Say so, and show what waits.
  const shared = working ? why("preview") : null;
  const reasonLine = (b: ContentButton, label: string) => {
    if (shared) return null;
    const w = why(b);
    return w ? line(b, `${label} is off.`, w) : null;
  };
  /** True when a press may go in the line; otherwise says why (not an error: the run is just busy). */
  const mayQueue = (): boolean => {
    const w = whyCannotQueue(runs, repo);
    setNotice(w);
    return !w;
  };
  const cancelQueued = async () => {
    if (!waiting) return;
    const e = await stop(waiting.id);
    setNotice(e ? { text: e } : null);
  };

  /** The ids to send, or an error shown to the person. */
  const ids = (): string | null => {
    try { return contentIdsToSend([...picked], items); } catch (e) { setError((e as Error).message); return null; }
  };

  const preview = async () => {
    if (!mayQueue()) return;
    setError(null); setWorking(true);
    try { setError(await start(repo, stageId, "content-preview")); } catch { setError("Could not start it. Try again."); } finally { setWorking(false); refresh(); }
  };
  const apply = async () => {
    if (!previewRun) return;
    const chosen = ids();
    if (chosen === null || !mayQueue()) return;
    setError(null); setWorking(true);
    try {
      const r = await applyContentAction(repo, stageId, previewRun, chosen);
      if ("error" in r) setError(r.error); else { adopt(r); router.refresh(); }
    } catch { setError("Could not start it. Try again."); } finally { setWorking(false); setSure(false); refresh(); }
  };

  const putLive = async () => {
    if (!previewRun) return;
    const chosen = ids();
    if (chosen === null || !mayQueue()) return;
    setError(null); setWorking(true);
    try {
      const r = await putLiveWithContentAction(repo, stageId, previewRun, chosen);
      if ("error" in r) setError(r.error); else { adopt(r); router.refresh(); }
    } catch { setError("Could not start it. Try again."); } finally { setWorking(false); setSureLive(false); refresh(); }
  };

  const toggle = (id: string) => setPicked((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const setKind = (k: ContentKind, on: boolean) => setRows(items.filter((i) => i.kind === k), on);
  const setRows = (rows: ContentItem[], on: boolean) => setPicked((cur) => { const n = new Set(cur); for (const i of rows) { if (on) n.add(i.id); else n.delete(i.id); } return n; });
  const n = picked.size;
  const nn = n.toLocaleString("en-US");
  const rowsNote = `${nn} ${n === 1 ? "row" : "rows"} ticked${clashPicked ? `, ${clashPicked.toLocaleString("en-US")} of them would unpublish on live` : ""}`;

  return (
    <>
      <div className="flex flex-col gap-3 rounded-xl bg-card p-5 border border-line">
        <div className="flex flex-wrap items-center gap-3">
          <Button tone="blue" disabled={off("preview")} onClick={preview}>1. Preview</Button>
          {done ? null : mode === "apply" ? (
            !sure ? (
              <Button tone="teal" disabled={off("apply")} onClick={() => setSure(true)}>2. Apply {previewRun ? `${nn} ticked ${n === 1 ? "row" : "rows"}` : "this preview"}</Button>
            ) : (
              <>
                <Button tone="red" disabled={off("confirm")} onClick={apply}>Yes, write {nn} {n === 1 ? "row" : "rows"} of run #{previewRun} to live</Button>
                <Button onClick={() => setSure(false)}>Cancel</Button>
              </>
            )
          ) : !sureLive ? (
            <Button tone="teal" disabled={off("put-live")} onClick={() => setSureLive(true)}>2. Put live with this content</Button>
          ) : (
            <>
              <Button tone="red" disabled={off("confirm")} onClick={putLive}>Yes, put the approved update live, then write {nn} {n === 1 ? "row" : "rows"} of run #{previewRun}</Button>
              <Button onClick={() => setSureLive(false)}>Cancel</Button>
            </>
          )}
        </div>
        {description ? <p className="text-[15px] text-muted"><span className="font-medium text-ink">What this site pushes</span> {description}</p> : null}
        <p className="text-[15px] text-muted"><span className="font-medium text-ink">Preview</span> {PREVIEW_HELP}</p>
        {previewRun && !done ? <p className="text-[15px] text-muted"><span className="font-medium text-ink">Step 2</span> {modeLine(mode, picked.size)}</p> : null}
        {previewRun && !done ? <p className="text-[15px] text-muted">{rowsNote}. Tick the rows below to choose what Apply writes.</p> : null}
        {sure || sureLive ? <p role="status" className="text-[15px] font-medium text-ink">This writes {rowsNote} to live. Every row is backed up first.</p> : null}
        {working ? line("shared", "Sending.", shared!) : null}
        {active && !waiting ? line("busy", "A run is going.", { ...describeBlockingRun(active, now), text: `${describeBlockingRun(active, now).text} ${QUEUE_HELP}` }) : null}
        {active && waiting ? (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-soft px-4 py-3 text-[15px]">
            <p className="flex-1">
              <span className="font-medium text-ink">{queuedTitle(waiting, active)}.</span> {describeBlockingRun(active, now).text} {KIND_LABEL[waiting.kind]} starts by itself when it ends.{" "}
              {active.url ? <a className="text-blue-fg underline" href={active.url} target="_blank" rel="noreferrer">Run on GitHub</a> : null}
            </p>
            <Button onClick={cancelQueued} className="min-h-11">Cancel queued</Button>
          </div>
        ) : null}
        {notice ? line("notice", "Not queued.", notice) : null}
        {reasonLine("preview", "Preview")}
        {done ? null : mode === "apply" ? (!sure ? reasonLine("apply", "Apply") : reasonLine("confirm", "The red button")) : null}
        {!done && mode === "put-live" ? (!sureLive ? reasonLine("put-live", "Put live with this content") : reasonLine("confirm", "The red button")) : null}
        {error ? <p role="alert" className="text-[15px] font-medium text-red-fg">{error}</p> : null}
      </div>

      {previewRun ? (
        <section aria-labelledby="pv-title" className="flex flex-col gap-3">
          {previewHeader}
          {CONTENT_KINDS.filter((k) => items.some((i) => i.kind === k)).map((k) => {
            const rows = items.filter((i) => i.kind === k);
            const selectable = SELECTABLE_KINDS.includes(k);
            const ticked = rows.filter((i) => picked.has(i.id)).length;
            return (
              <details key={k} className="rounded-xl bg-card border border-line" open={k === "newer-here" || k === "unpublish" || k === "mismatch" || k === "update"}>
                <summary className="flex min-h-[52px] cursor-pointer items-center justify-between px-5 text-lg font-medium">
                  <span>{CONTENT_KIND_LABEL[k]}</span><span className="text-muted">{selectable ? `${ticked.toLocaleString("en-US")} of ${rows.length.toLocaleString("en-US")} ticked` : rows.length.toLocaleString("en-US")}</span>
                </summary>
                {k === "unpublish" ? <p role="note" className="border-t border-chip bg-amber-soft px-5 py-3 text-[15px] font-medium text-amber-ink">Applying these takes them off public view on live. They start unticked: tick the ones you want, or Tick all.</p> : null}
                {k === "mismatch" ? <p role="note" className="border-t border-chip px-5 py-3 text-[15px] text-muted">These cannot be applied: the same id is a different kind of content on live. They are never written. The reason is next to each.</p> : null}
                {selectable ? (
                  <div className="flex flex-wrap gap-2 border-t border-chip px-5 py-2">
                    <Button onClick={() => setKind(k, true)} className="min-h-11">Tick all {rows.length.toLocaleString("en-US")}</Button>
                    <Button onClick={() => setKind(k, false)} className="min-h-11">Untick all</Button>
                    {!canApply ? <span className="self-center text-[15px] text-muted">{applyNote ?? "Only a code owner can choose rows."}</span> : null}
                  </div>
                ) : null}
                {groupByType(rows).map((g) => (
                  <TypeRows key={`${k}-${g.type}`} kind={k} type={g.type} rows={g.rows} single={rows.length === g.rows.length} selectable={selectable} picked={picked} toggle={toggle} setRows={setRows} />
                ))}
              </details>
            );
          })}
        </section>
      ) : (
        <p className="text-muted">No preview yet. Press Preview to see what would change.</p>
      )}
    </>
  );
}

/**
 * One type's rows inside a kind (e.g. the photos among the updates): a heading with the count, Tick all / Untick all
 * for this type, and the rows. A group over FOLD_GROUP_OVER rows starts folded, and its rows are drawn only when open.
 */
function TypeRows({ kind, type, rows, single, selectable, picked, toggle, setRows }: { kind: ContentKind; type: string; rows: ContentItem[]; single: boolean; selectable: boolean; picked: Set<string>; toggle: (id: string) => void; setRows: (rows: ContentItem[], on: boolean) => void }) {
  const [open, setOpen] = useState(rows.length <= FOLD_GROUP_OVER);
  const ticked = rows.filter((i) => picked.has(i.id)).length;
  const all = ticked === rows.length;
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (box.current) box.current.indeterminate = ticked > 0 && !all; }, [ticked, all]);
  const list = (
    <ul className="max-h-[420px] overflow-auto px-5 py-2 text-[15px]">
      {rows.map((i) => (
        <li key={`${kind}-${i.id}-${i.title}`} className="flex items-center gap-3 py-1">
          {selectable ? (
            <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-3">
              <input type="checkbox" className="h-5 w-5 shrink-0 cursor-pointer" checked={picked.has(i.id)} onChange={() => toggle(i.id)} aria-label={`${picked.has(i.id) ? "Untick" : "Tick"} ${i.title || `row ${i.id}`}`} />
              <span className="w-20 shrink-0 font-mono text-muted">{i.id}</span><span className="w-28 shrink-0 truncate text-muted">{i.type}</span><span className="flex-1">{i.title || "(no title)"}</span>
              {kind === "unpublish" ? <span className="rounded-full bg-amber-soft px-3 py-0.5 text-sm font-medium text-amber-ink">will unpublish on live</span> : null}
            </label>
          ) : (
            <><span className="w-20 shrink-0 font-mono text-muted">{i.id}</span><span className="w-28 shrink-0 truncate text-muted">{i.type}</span><span className="flex-1">{i.title || "(no title)"}{kind === "mismatch" ? <span className="block text-muted">{i.reason ?? "The id on live is a different kind of content, so it cannot be applied."}</span> : null}</span></>
          )}
        </li>
      ))}
    </ul>
  );
  // A kind with one type only: no extra heading, the kind's own Tick all already covers it.
  if (single && rows.length <= FOLD_GROUP_OVER) return <div className="border-t border-chip">{list}</div>;
  const name = typeHeading(type);
  return (
    <details className="border-t border-chip" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="flex min-h-[52px] cursor-pointer flex-wrap items-center gap-3 px-5 text-[17px] font-medium">
        {selectable ? (
          <input ref={box} type="checkbox" className="h-5 w-5 shrink-0 cursor-pointer" checked={all} onChange={() => setRows(rows, !all)} onClick={(e) => e.stopPropagation()}
            aria-label={`${all ? "Untick" : "Tick"} all ${typeCount(type, rows.length)}`} />
        ) : null}
        <span className="flex-1">{name}</span>
        <span className="text-[15px] text-muted">{selectable ? `${ticked.toLocaleString("en-US")} of ${rows.length.toLocaleString("en-US")} ticked` : rows.length.toLocaleString("en-US")}</span>
      </summary>
      {open ? list : null}
    </details>
  );
}
