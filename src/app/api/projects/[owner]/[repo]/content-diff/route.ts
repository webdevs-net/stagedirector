import { NextResponse } from "next/server";
import { getContentPreview, getProject } from "@/lib/data";
import { knownTitles } from "@/lib/contentPush";
import { withKnownTitles } from "@/lib/local/contentDiffParse";
import { readContentDiff, warmContentDiff } from "@/lib/local/contentDiff";
import { warmRunners } from "@/lib/github/ondemandWant";

export const dynamic = "force-dynamic";

// "What differs now" (tools.contentDiff), local mode only. GET reads the last compare; POST also starts a
// background fetch when the local copy is over a minute old (the page calls it on open and on focus).
// Both answer at once: the page polls while `fetching` is true.
async function view(owner: string, repo: string, warm: boolean) {
  const project = await getProject(`${owner}~${repo}`);
  if (!project) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (warm) {
    await warmContentDiff(project.repo, project.config);
    await warmRunners(project.repo, project.config);
  }
  const v = await readContentDiff(project.repo, project.config);
  // Rows the compare left untitled take the latest preview's title (from the page cache: no extra GitHub call).
  // Only the changed rows' titles go to the page.
  if (v.diff && project.config.tools?.pushContent && Object.keys(v.diff.rows).some((id) => !v.diff!.titles[id])) {
    const live = project.config.stages.at(-1);
    const found = live ? await getContentPreview(project.repo, live.id).catch(() => null) : null;
    if (found) v.diff = withKnownTitles(v.diff, knownTitles(found.preview.items));
  }
  return NextResponse.json(v, { headers: { "Cache-Control": "no-store" } });
}

export async function GET(_req: Request, ctx: { params: Promise<{ owner: string; repo: string }> }) {
  const { owner, repo } = await ctx.params;
  return view(owner, repo, false);
}

export async function POST(_req: Request, ctx: { params: Promise<{ owner: string; repo: string }> }) {
  const { owner, repo } = await ctx.params;
  return view(owner, repo, true);
}
