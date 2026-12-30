"use server";

// Server actions. Each is triggered by a person pressing a button; none
// approves or pushes live on its own. Runs go through the mock run interface
// (getActiveRuns/startRun/stopRun in src/lib/mock.ts), which the data layer
// will replace with GitHub workflow runs.
import * as data from "@/lib/data";

export async function startRunAction(repo: string, stageId: string, kind: data.RunKind, commit?: string, overwrite = false) {
  return data.startRun(repo, stageId, kind, commit, overwrite);
}

export async function listRunsAction() {
  return data.getActiveRuns();
}

export async function stopRunAction(runId: string) {
  return data.stopRun(runId);
}

export async function runLogAction(repoSlug: string, stageId: string) {
  return data.getRunLog(repoSlug, stageId);
}

export async function approveForLive(repo: string, commit: string): Promise<{ ok: boolean; error?: string }> {
  const error = await data.approve(repo, commit);
  return error ? { ok: false, error } : { ok: true };
}

export async function pinAction(repo: string, stageId: string, pin: boolean) {
  return data.pinStage(repo, stageId, pin);
}

export async function runChecksAction(repoSlug: string, stageId: string, when: "before" | "after") {
  return data.runStageChecks(repoSlug, stageId, when);
}

// Server actions are only called from the dashboard's own pages by a signed-in
// person (Claude sessions use the HTTP API with X-Stagedirector-Agent: claude).
export async function answerRequestAction(repo: string, requestId: string, ok: boolean) {
  return data.answerRequest(repo, requestId, ok);
}

/** Background poll and the Refresh button: re-read GitHub, then the page re-renders from fresh data. */
export async function refreshNowAction() {
  await data.refreshFromGithub();
}

/** Push content: Apply the preview the owner is looking at. Only a code owner, as a person (checked on the server and by the workflow). */
export async function putLiveWithContentAction(repo: string, stageId: string, previewRun: number, contentIds = "") {
  return data.putLiveWithContent(repo, stageId, previewRun, contentIds);
}

export async function applyContentAction(repo: string, stageId: string, previewRun: number, contentIds = "") {
  return data.applyContent(repo, stageId, previewRun, contentIds);
}

/** Quiet start of a content preview when none is fresh (after a staging deploy, or when the Content card opens). */
export async function autoPreviewAction(repo: string) {
  return data.autoContentPreview(repo);
}

/** Quiet start of the go-live check when what is on staging has none (after a run ends, or when the project page opens). */
export async function autoGoLiveCheckAction(repo: string) {
  return data.autoGoLiveCheck(repo);
}
