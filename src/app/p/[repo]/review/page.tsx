import { ActionButton } from "@/components/ActionButton";
import { loadProject, type PageProps } from "@/components/load";
import { BackLink, ButtonLink, Card, Icon, Page } from "@/components/ui";
import { CheckPanel } from "@/components/CheckPanel";
import { ScreenPairs } from "@/components/ScreenPairs";
import { getScreens } from "@/lib/data";
import { wording } from "@/lib/wording";

export default async function ReviewPage({ params, searchParams }: PageProps) {
  const { project: p, viewer, base, q, sp } = await loadProject(params, searchParams);
  const idx = Math.min(Number(sp.i ?? 0) || 0, Math.max(p.waiting.length - 1, 0));
  const c = p.waiting[idx];
  const last = p.config.stages[p.config.stages.length - 1];
  const commit = p.stages[p.stages.length - 2]?.commit ?? "";
  const isOwner = viewer.role === "code-owner";
  const before = p.config.stages[p.config.stages.length - 2];
  const slug = decodeURIComponent((await params).repo);
  const size = sp.size === "phone" ? "phone" : "desktop";
  const w = wording(p.config);
  // An app has no pages to photograph: its review is the list of changes.
  const screens = before && w.siteTools ? await getScreens(slug, before.id) : null;

  return (
    <Page width="max-w-[860px]">
      <BackLink href={`${base}${q}`} label={p.config.name} />
      <h1 className="text-3xl font-semibold">{w.reviewTitle}</h1>
      {!c ? (
        <p className="rounded-xl bg-card p-6 text-muted">Nothing is waiting for {last.name.toLowerCase()}.</p>
      ) : (
        <Card aria-labelledby="ba-title" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium text-muted">Change {idx + 1} of {p.waiting.length}</span>
            <h2 id="ba-title" className="text-xl font-semibold">{c.title}</h2>
            {c.summary && c.summary !== c.title && <p className="text-soft">{c.summary}</p>}
            {c.url && <a href={c.url} target="_blank" rel="noreferrer" className="w-fit text-[15px] font-medium text-blue-fg underline">Full details on GitHub</a>}
          </div>
          {w.siteTools && <h3 className="font-semibold">How the site looks: live now, and after this change</h3>}
          {w.siteTools && <ScreenPairs
            screens={screens}
            slug={slug}
            liveId={last.id}
            liveName={last.name}
            afterId={before?.id ?? ""}
            afterName={before?.name ?? "Staging"}
            size={size}
            sizeHref={(s) => `${base}/review?i=${idx}${s === "phone" ? "&size=phone" : ""}${q ? "&as=developer" : ""}`}
          />}
          <nav aria-label="Changes" className="flex flex-wrap items-center gap-2">
            {idx > 0 && <ButtonLink href={`${base}/review?i=${idx - 1}${q ? "&as=developer" : ""}`} tone="plain">← Previous change</ButtonLink>}
            {idx < p.waiting.length - 1 && <ButtonLink href={`${base}/review?i=${idx + 1}${q ? "&as=developer" : ""}`} tone="plain">Next change →</ButtonLink>}
            <span className="flex flex-wrap gap-1.5" aria-label="Jump to a change">
              {p.waiting.map((w, i) => (
                <ButtonLink key={w.pr || w.commit} href={`${base}/review?i=${i}${q ? "&as=developer" : ""}`} tone={i === idx ? "blue" : "plain"} className="min-w-11 rounded-full" aria-label={`Change ${i + 1}: ${w.title}`} title={w.title}>
                  {i + 1}
                </ButtonLink>
              ))}
            </span>
          </nav>
        </Card>
      )}

      {c && before?.url && <CheckPanel repoSlug={slug} stageId={before.id} stageName={before.name} when="before" auto />}

      {p.config.liveTodo && p.config.liveTodo.length > 0 && (
        <Card aria-labelledby="todo-title" className="flex flex-col gap-3">
          <h2 id="todo-title" className="text-xl font-semibold">{w.todoTitle}</h2>
          <ul className="flex flex-col gap-2">
            {p.config.liveTodo.map((t) => (
              <li key={t}>
                <label className="flex min-h-11 items-center gap-3 rounded-lg bg-chip px-4">
                  <input type="checkbox" className="h-6 w-6 accent-teal" /> {t}
                </label>
              </li>
            ))}
            {p.config.tools?.clearCache && (
              <li className="flex min-h-11 items-center gap-3 rounded-lg bg-teal-soft px-4 text-teal-ink">
                <Icon name="check" /> Clear cache (done for you)
              </li>
            )}
          </ul>
        </Card>
      )}

      {c && (isOwner ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <ActionButton act="approve" repo={p.repo} arg={commit} next={`${base}/live?approved=1`} className="min-h-16 bg-blue text-[19px] text-white">
            Looks good, approve
          </ActionButton>
          <ButtonLink href={`${base}${q}`} tone="amber" className="min-h-16 text-[19px]">Something&apos;s off</ButtonLink>
        </div>
      ) : (
        <p className="rounded-lg bg-blue-soft p-4 text-center font-medium text-blue-ink">Only a code owner can approve. Ask a code owner to look at this.</p>
      ))}
    </Page>
  );
}
