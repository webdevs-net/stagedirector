import { ProjectNav } from "@/components/ProjectNav";
import { Banner } from "@/components/Banner";
import { loadProject, type PageProps } from "@/components/load";
import { Button, ButtonLink, Card, Chevron, Icon, Page } from "@/components/ui";
import { UpdateStagingButton } from "@/components/UpdateStagingButton";
import { extraStages } from "@/lib/extraStages";
import { StagingCard } from "@/components/StagingCard";
import { LocalWorkCard, LocalWorkFolded, LocalWorkNote, localNeedsLook } from "@/components/LocalWorkCard";
import { readLocalWork } from "@/lib/local/git";
import { runningDetail, runningHeadline } from "@/components/runningText";
import { PinButton } from "@/components/PinButton";
import { RequestsCard } from "@/components/RequestsCard";
import { mayAnswer } from "@/lib/auth/permissions";
import { PreviewToggle } from "@/components/PreviewToggle";
import { RunnerBanner, RunnersPanel } from "@/components/RunnerBanner";
import { ContentCard } from "@/components/ContentCard";
import { changeCount, changeTypes, previewState } from "@/lib/contentPush";
import { getActivity, getContentPreview, getGoLiveCheck, releaseCandidates, repoToSlug, runnerReport, runnerStatus, stageLink } from "@/lib/data";
import { unresolvedFailures, verbOf } from "@/lib/runResult";
import { unsavedWorkOf } from "@/lib/unsavedWork";
import { goLiveCheckOf } from "@/lib/goLiveCheck";
import { GoLiveCheckBanner } from "@/components/GoLiveCheckBanner";
import { GoLiveRehearsal } from "@/components/GoLiveRehearsal";
import { rehearsalState } from "@/lib/rehearsal";
import { isRefusedNote } from "@/lib/refusal";
import { UnsavedWorkBanner } from "@/components/UnsavedWorkBanner";
import { FoldedBanners } from "@/components/FoldedBanners";
import { BuildFromTag } from "@/components/BuildFromTag";
import { commitLabel, wording } from "@/lib/wording";

export default async function ProjectPage({ params, searchParams }: PageProps) {
  const { project: p, viewer, realRole, base, q, sp } = await loadProject(params, searchParams);
  const stages = p.config.stages;
  const first = stages[0];
  const last = stages[stages.length - 1];
  const middle = stages.length > 2 ? stages[stages.length - 2] : null;
  const extras = middle ? extraStages(stages) : [];
  const st = (id: string) => p.stages.find((s) => s.stageId === id);
  const isOwner = viewer.role === "code-owner";
  const approved = !!p.extras.approval;
  const n = p.waiting.length;
  const liveUnknown = p.lastKnown === null; // never deployed or checked by Stage Director: no comparison with live
  const liveSync = st(last.id)?.outOfSync ?? [];
  const [local, runnerHealth, runners, tags, activity, lastUrl] = await Promise.all([
    readLocalWork(p.repo, p.config.branch),
    runnerStatus([p]),
    runnerReport([p]).catch(() => []),
    p.config.type === "app" ? releaseCandidates(p.repo, p.config.branch) : Promise.resolve([]),
    getActivity(repoToSlug(p.repo)).catch(() => []),
    last.url ? stageLink(last.url) : Promise.resolve(undefined),
  ]);
  const hasContent = !!p.config.tools?.pushContent && !!middle;
  const contentView = hasContent ? await getContentPreview(p.repo, last.id).catch(() => null) : null;
  const contentState = previewState({
    running: false,
    liveCommit: st(last.id)?.commit ?? null,
    stagingDeployedAt: middle ? st(middle.id)?.deployedAt ?? null : null,
    preview: contentView ? { passed: contentView.ref.passed, failed: contentView.state === "failed", at: contentView.ref.at, commit: contentView.commit, empty: contentView.preview.empty, applied: contentView.ref.applied } : null,
  });
  const hasCheck = !!p.config.tools?.preflight && !!middle;
  const checkView = hasCheck ? await getGoLiveCheck(p.repo, last.id).catch(() => null) : null;
  const rehearsal = hasCheck ? rehearsalState({ staging: st(middle!.id) ?? null, live: st(last.id) ?? null, check: checkView }) : "off";
  const failures = p.busy ? [] : unresolvedFailures(activity, p.stages);
  const stageNameOf = (id?: string) => stages.find((s) => s.id === id)?.name ?? "A stage";
  const midRunning = middle ? st(middle.id)?.running ?? null : null;
  const liveRunning = st(last.id)?.running ?? null;
  const middlePinned = !!middle && !!st(middle.id)?.pinned;
  const livePinned = !!st(last.id)?.pinned;
  const pinnable = stages.filter((s) => s.pushers !== "none");
  const mayPin = (s: (typeof stages)[number]) => (s.pushers === "code-owners" ? isOwner : viewer.role !== "viewer");
  // Stages whose Claude requests this viewer may OK (the server checks again).
  const w = wording(p.config);
  const liveLabel = commitLabel(st(last.id)?.commit, st(last.id)?.version);
  const answerable = stages.filter((s) => mayAnswer(p.config, s.id, viewer.login, viewer.role).ok).map((s) => s.id);

  return (
    <Page>
      <ProjectNav name={p.config.name} base={base} q={q} active="overview" />
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-muted">
            {viewer.name} · {isOwner ? "code owner" : "developer"}
          </p>
          <h1 className="text-[34px] font-semibold leading-tight">{p.config.name}</h1>
        </div>
      </header>

      <RequestsCard repo={p.repo} requests={p.extras.requests} stages={stages} answerable={answerable} />

      <div className="flex flex-col gap-3">
        <RunnerBanner health={runnerHealth} stages={stages} />
        {p.busy && <Banner kind="busy" title={`${p.busy.by} is updating ${p.busy.stageId}`} detail="Other buttons wait until it's done · about 1 min" action={{ label: "Watch", href: `${base}/updating${q}` }} />}
        {failures.map((f) => (
          unsavedWorkOf(f.note) && f.stageId ? (
            <UnsavedWorkBanner key={f.id} repo={p.repo} stageId={f.stageId} stageName={stageNameOf(f.stageId)} work={unsavedWorkOf(f.note)!} historyHref={`${base}/history${q}`}
              canOverwrite={(stages.find((s) => s.id === f.stageId)?.pushers === "code-owners" ? isOwner : viewer.role !== "viewer")} />
          ) : goLiveCheckOf(f.note) && f.stageId ? (
            <GoLiveCheckBanner key={f.id} repo={p.repo} stageId={f.stageId} stageName={stageNameOf(f.stageId)} failure={goLiveCheckOf(f.note)!} historyHref={`${base}/history${q}`}
              canOverride={isOwner} />
          ) : (
            <Banner key={f.id} kind={isRefusedNote(f.note) ? "refused" : "undid"} title={`${stageNameOf(f.stageId)} ${verbOf(f)}`} detail={f.note && !f.note.startsWith("http") ? f.note : "The run on GitHub failed. Nothing new is on this stage."} action={{ label: "Why?", href: `${base}/history${q}` }} />
          )
        ))}
        <FoldedBanners>
          {p.extras.safetyNetUndid && <Banner kind="undid" title="Safety net undid an update" detail={p.extras.safetyNetUndid} action={{ label: "Why?", href: `${base}/history${q}` }} />}
          {w.siteTools && liveSync.length > 0 && <Banner kind="sync" title="Out of sync" detail={`Someone changed ${liveSync.length} file on the ${last.name.toLowerCase()} directly`} action={{ label: "Look", href: `${base}/toolbox${q}#sync` }} />}
          {liveRunning && <Banner kind="sync" title={`${last.name}: ${runningHeadline(liveRunning, p.config.branch)}`} detail={`${runningDetail(liveRunning)}. Putting live from here still needs the usual approval.`} />}
          {p.extras.quietHours && <Banner kind="quiet" title="Quiet hours" detail={p.extras.quietHours} />}
        </FoldedBanners>
      </div>

      {/* Local checkout: a full card up here only when it needs a look; otherwise one folded line further down. */}
      {local && localNeedsLook(local) && <LocalWorkCard work={local} mainBranch={p.config.branch} />}

      {middle && (
        <Card aria-labelledby="work-title" className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="work-title" className="text-2xl font-semibold">Everyday work</h2>
            {middle.trigger === "auto" && <span className="rounded-full bg-chip px-3.5 py-2 text-[15px] font-medium text-soft">{middle.name} updates by itself when the {p.config.branch} branch changes</span>}
          </div>
          <div className="grid grid-cols-1 items-center gap-3 md:grid-cols-[1fr_56px_1fr]">
            <div className="flex flex-col gap-1.5 rounded-xl bg-chip p-5">
              <span className="text-sm font-medium text-muted">{first.name} · branch <span className="font-mono">{p.config.branch}</span></span>
              <span className="text-xl font-semibold">Your {first.name.toLowerCase()} work</span>
              <span className="text-[15px] text-muted">Latest: {p.waiting[p.waiting.length - 1]?.title ?? "no new changes"}</span>
              {first.url && <ButtonLink href={first.url} className="mt-2.5 min-h-14">Open {first.name.toLowerCase()} site</ButtonLink>}
            </div>
            <div aria-hidden="true" className="flex justify-center text-faint max-md:rotate-90"><Icon name="arrow" size={40} /></div>
            <StagingCard
              name={middle.name}
              branch={`the ${p.config.branch} branch`}
              url={middle.url}
              running={midRunning}
              behindBy={st(middle.id)?.behindBy ?? 0}
              commit={st(middle.id)?.commit ?? null}
              deployedAt={st(middle.id)?.deployedAt ?? null}
              pinned={middlePinned}
              version={st(middle.id)?.version ?? null}
              openLabel={w.openMiddle(middle.name)}
            />
          </div>
          {middlePinned ? (
            <p className="flex min-h-[60px] items-center justify-center gap-2 rounded-xl bg-amber-soft px-5 text-center text-lg font-semibold text-amber-ink">
              <Icon name="lock" /> {middle.name} is pinned, so it won&apos;t update. Unpin it below to update again.
            </p>
          ) : w.isApp ? (
            <BuildFromTag repo={p.repo} stageId={middle.id} stageName={middle.name} tags={tags} current={st(middle.id)?.commit ?? null} />
          ) : (
            <div className="flex flex-col gap-2.5">
              <UpdateStagingButton repo={p.repo} stageId={middle.id} label={`Update ${middle.name.toLowerCase()} from the ${p.config.branch} branch`}
                quiet={!!st(middle.id)?.commit && (st(middle.id)?.behindBy ?? 0) === 0 && !midRunning} />
              {local && <LocalWorkNote work={local} mainBranch={p.config.branch} />}
            </div>
          )}
        </Card>
      )}

      {extras.map((x) => (
          <Card key={x.id} aria-label={x.name} className="flex flex-col gap-5">
            <StagingCard
              name={x.name}
              branch={`the ${p.config.branch} branch`}
              url={x.url}
              running={st(x.id)?.running ?? null}
              behindBy={st(x.id)?.behindBy ?? 0}
              commit={st(x.id)?.commit ?? null}
              deployedAt={st(x.id)?.deployedAt ?? null}
              pinned={!!st(x.id)?.pinned}
              version={st(x.id)?.version ?? null}
              openLabel={`Open ${x.name.toLowerCase()}`}
            />
            {st(x.id)?.pinned ? (
              <p className="flex min-h-[60px] items-center justify-center gap-2 rounded-xl bg-amber-soft px-5 text-center text-lg font-semibold text-amber-ink">
                <Icon name="lock" /> {x.name} is pinned, so it won&apos;t update. Unpin it below to update again.
              </p>
            ) : (
              <UpdateStagingButton repo={p.repo} stageId={x.id} label={`Update ${x.name.toLowerCase()} from the ${p.config.branch} branch`}
                quiet={!!st(x.id)?.commit && (st(x.id)?.behindBy ?? 0) === 0 && !st(x.id)?.running} />
            )}
          </Card>
      ))}

      {hasContent && middle && (
        <ContentCard
          repo={p.repo}
          stageId={last.id}
          reviewHref={`${base}/content${q}`}
          canRun={viewer.role !== "viewer"}
          blockedNote={viewer.role === "viewer" ? "You can look but not start a preview. Ask a developer or a code owner." : null}
          facts={{
            state: contentState,
            changes: contentView ? changeCount(contentView.preview.items) : 0,
            types: contentView ? changeTypes(contentView.preview.items) : [],
            unpublish: contentView?.preview.counts.unpublish ?? 0,
            stagingName: middle.name,
            liveName: last.name,
            at: contentView?.ref.at ?? null,
            emptySince: contentView?.preview.empty ?? null,
            codeWaiting: !liveUnknown && n > 0,
          }}
        />
      )}

      <details open={n <= 1} className="flex flex-col gap-3">
        <summary className="flex min-h-[52px] cursor-pointer items-center justify-between gap-3">
        <h2 id="changes-title" className="text-xl font-semibold">
          On {middle?.name.toLowerCase() ?? first.name.toLowerCase()}, not on {last.name.toLowerCase()} yet <span className="text-base font-medium text-muted">· {n} {n === 1 ? "change" : "changes"}{liveUnknown ? ` · ${last.name.toLowerCase()} not checked` : ""}</span>
        </h2>
        {n > 1 ? <Chevron /> : null}
        </summary>
        {liveUnknown && <p className="rounded-xl bg-amber-soft p-6 text-soft">Stage Director has never deployed or checked {last.name.toLowerCase()}, so it cannot tell exactly what is new there. Below are {middle?.name.toLowerCase() ?? "main"}&apos;s latest changes; {w.isApp ? `releasing to users sends the ${middle?.name.toLowerCase() ?? "main"} version` : `putting ${last.name.toLowerCase()} live sends everything on ${middle?.name.toLowerCase() ?? "main"}`}.</p>}
        {!liveUnknown && n === 0 && <p className="rounded-xl bg-card p-6 text-muted">Nothing waiting. {last.name} matches {middle?.name.toLowerCase() ?? "main"}.</p>}
        {p.waiting.map((c, i) => (
          <details key={c.pr || c.commit} open={n === 1 && i === 0} className="rounded-xl bg-card border border-line">
            <summary className="flex min-h-[60px] items-center gap-3.5 px-5">
              <span className="flex-1 text-lg font-semibold">{c.title}</span>
              <span className="text-sm font-medium text-muted">{c.pr ? `PR #${c.pr}` : `commit ${c.commit?.slice(0, 7)}`}</span>
              <Chevron />
            </summary>
            <div className="flex flex-col gap-3.5 px-5 pb-5">
              <p className="leading-relaxed text-soft">{c.summary}</p>
              <div className="flex flex-wrap gap-2.5">
                {middle?.url && <ButtonLink href={new URL(c.pages?.[0] ?? "/", middle.url).toString()} tone="plain" className="bg-teal-soft text-teal-ink">{w.seeOnMiddle(middle.name)}</ButtonLink>}
                {lastUrl && <ButtonLink href={w.isApp ? lastUrl : new URL(c.pages?.[0] ?? "/", lastUrl).toString()} tone="amber">{w.seeLast}</ButtonLink>}
                <ButtonLink href={c.url} tone="plain">Full details</ButtonLink>
              </div>
            </div>
          </details>
        ))}
      </details>
      <section aria-labelledby="live-title" className="flex flex-col gap-4 rounded-xl border border-dashed border-line-strong bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-amber-soft text-amber-fg"><Icon name="lock" size={22} /></span>
            <div>
              <h2 id="live-title" className="text-[21px] font-semibold">{last.name}</h2>
              <span className="text-[15px] text-muted">{liveLabel ? `${liveLabel} · ` : ""}{w.lockNote}</span>
            </div>
          </div>
          {lastUrl && <ButtonLink href={lastUrl} tone="amber">{w.openLast(last.name)}</ButtonLink>}
        </div>

        <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <li className="flex flex-col gap-1 rounded-xl bg-teal-soft px-4 py-3.5">
            <span className="text-[13px] font-semibold text-teal-ink">Step 1 · done</span>
            <span className="font-semibold">On {middle?.name.toLowerCase() ?? "main"}</span>
          </li>
          <li className={`flex flex-col gap-1 rounded-xl px-4 py-3.5 ${approved ? "bg-teal-soft" : "border border-blue bg-blue-soft"}`} aria-current={approved ? undefined : "step"}>
            <span className={`text-[13px] font-semibold ${approved ? "text-teal-ink" : "text-blue-ink"}`}>Step 2 · {approved ? "done" : "now"}</span>
            <span className="font-semibold">Code owner approves</span>
          </li>
          <li className={`flex flex-col gap-1 rounded-xl px-4 py-3.5 ${approved ? "border border-blue bg-blue-soft" : "bg-chip"}`}>
            <span className={`text-[13px] font-semibold ${approved ? "text-blue-ink" : "text-muted"}`}>Step 3 · {approved ? "now" : "locked"}</span>
            <span className={`font-semibold ${approved ? "" : "text-muted"}`}>{w.putLive}</span>
          </li>
        </ol>

        {rehearsal !== "off" && (
          <GoLiveRehearsal repo={p.repo} stageId={last.id} state={rehearsal} view={checkView} canRun={isOwner}
            askKey={`${st(middle!.id)?.commit}:${st(middle!.id)?.deployedAt}`} hold={hasContent && (contentState === "none" || contentState === "stale")} />
        )}

        {isOwner ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ButtonLink href={`${base}/review${q}`} tone="blue" className="min-h-16 text-[19px]">Review and approve</ButtonLink>
            {approved && !livePinned ? (
              <ButtonLink href={`${base}/live${q}`} tone="blue" className="min-h-16 text-[19px]">{w.putLive}</ButtonLink>
            ) : (
              <Button disabled aria-describedby="live-lock" className="min-h-16 bg-track text-[19px] text-soft">
                <Icon name="lock" /> {w.putLive}
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Button tone="blue" className="min-h-16 text-[19px]">Ask a code owner</Button>
            <Button disabled aria-describedby="live-lock" className="min-h-16 bg-track text-[19px] text-soft"><Icon name="lock" /> {w.putLive}</Button>
          </div>
        )}
        <p id="live-lock" className="text-center text-[15px] text-muted">
          {livePinned
            ? `${last.name} is pinned. Unpin it below before ${w.isApp ? "releasing" : "putting changes live"}.`
            : approved
            ? `Approved by ${p.extras.approval?.by}. Ready to ${w.isApp ? "release" : "put live"}.`
            : isOwner
              ? `Unlocks once a code owner approves ${n === 1 ? "this change" : `these ${n} changes`}.`
              : w.isApp ? "Only code owners can approve and release to users. Ask one to review." : "Only code owners can approve and put changes live. Ask one to review."}
        </p>
        {realRole === "code-owner" && <PreviewToggle base={base} sp={sp} current={isOwner ? "code-owner" : "developer"} />}
      </section>

      {local && !localNeedsLook(local) && <LocalWorkFolded work={local} mainBranch={p.config.branch} />}

      <details className="flex flex-col gap-3 rounded-xl bg-card px-5 py-3 border border-line">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 font-semibold">
        <span>Pin a version and runners{runners.some((r) => r.warnings.length > 0) ? " · runners need a look" : ""}</span>
        <Chevron />
      </summary>
      <section aria-labelledby="pin-title" className="flex flex-col gap-3 rounded-xl bg-card p-5 border border-line sm:p-6">
        <div>
          <h2 id="pin-title" className="text-xl font-semibold">Pin a version</h2>
          <p className="text-[15px] text-muted">A pinned stage keeps the version it has: no updates and no undos until someone unpins it. {last.name} can only be pinned by a code owner.</p>
        </div>
        <ul className="flex flex-col gap-2.5">
          {pinnable.map((s) => {
            const pinned = !!st(s.id)?.pinned;
            return (
              <li key={s.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 ${pinned ? "bg-amber-soft" : "bg-chip"}`}>
                <span className="flex items-center gap-2.5 font-semibold">
                  {pinned && <Icon name="lock" className="text-amber-fg" />}
                  {s.name} <span className="font-medium text-muted">· {pinned ? "pinned" : "not pinned"}</span>
                </span>
                {mayPin(s) ? <PinButton repo={p.repo} stageId={s.id} stageName={s.name} pinned={pinned} /> : <span className="text-sm text-muted">Code owners only</span>}
              </li>
            );
          })}
        </ul>
      </section>
      <details open={runners.some((r) => r.warnings.length > 0)} className="rounded-xl bg-card px-5 py-4 border border-line">
        <summary className="flex min-h-12 items-center font-semibold">Runners{runners.some((r) => r.warnings.length > 0) ? " · needs a look" : ""}</summary>
        <div className="pt-2 text-[15px] text-soft">
          <RunnersPanel reports={runners} showProject={false} />
        </div>
      </details>
      </details>
    </Page>
  );
}
