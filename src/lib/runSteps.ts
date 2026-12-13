import type { ProjectConfig } from "./types";

// The plain steps a content run shows. A project can list its own in stagedirector.yml
// (`tools.pushContent.previewSteps` / `applySteps`, engine/contract.md "tools.pushContent");
// without them these say "content", since a site's scripts may move any kind of row.

export const CONTENT_PREVIEW_STEPS = ["Exporting staging's content", "Dry run on live (nothing changes)"];
export const CONTENT_APPLY_STEPS = ["Checking the export is the one previewed", "Backing up rows on live", "Writing content to live", "Making sure the site still loads"];

/** The project's own labels for a content run, or null when it lists none (or it is another kind of run). */
export function projectContentSteps(kind: string, config: Pick<ProjectConfig, "tools"> | null | undefined): string[] | null {
  const pc = config?.tools?.pushContent;
  const own = kind === "content-preview" ? pc?.previewSteps : kind === "content-apply" ? pc?.applySteps : undefined;
  return own?.length ? own : null;
}

/** The labels a content run shows: the project's own, else the general ones. */
export function contentSteps(kind: "content-preview" | "content-apply", config: Pick<ProjectConfig, "tools"> | null | undefined): string[] {
  return projectContentSteps(kind, config) ?? (kind === "content-preview" ? CONTENT_PREVIEW_STEPS : CONTENT_APPLY_STEPS);
}

/**
 * Which of a project's own labels is current. The dashboard sees only the workflow's phases (plain step
 * 0 = checking and getting ready, 1 = a backup step, 2 = the main command, 3 = finishing), never what the
 * command is doing inside, so: the first label while checking, the second while the command runs, the last
 * while finishing. All are ticked once the run passes.
 */
export function ownLabelStep(plain: number, count: number): number {
  if (count <= 1 || plain <= 0) return 0;
  if (plain >= 3) return count - 1;
  return 1;
}
