import { NextResponse } from "next/server";
import { getProject } from "@/lib/data";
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
  return NextResponse.json(await readContentDiff(project.repo, project.config), { headers: { "Cache-Control": "no-store" } });
}

export async function GET(_req: Request, ctx: { params: Promise<{ owner: string; repo: string }> }) {
  const { owner, repo } = await ctx.params;
  return view(owner, repo, false);
}

export async function POST(_req: Request, ctx: { params: Promise<{ owner: string; repo: string }> }) {
  const { owner, repo } = await ctx.params;
  return view(owner, repo, true);
}
