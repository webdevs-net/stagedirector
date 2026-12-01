import Link from "next/link";

import { previewHref, type PreviewMode as Mode } from "./previewHref";

/**
 * Two-option switch: see this page as a code owner (you) or as a developer would.
 * The current view is shown selected and is not a link, so pressing it does nothing.
 * Display only: real roles still come from CODEOWNERS and every action is checked on the server.
 */
export function PreviewToggle({ base, sp, current }: { base: string; sp: Record<string, string | string[] | undefined>; current: Mode }) {
  const opts: { mode: Mode; label: string }[] = [
    { mode: "code-owner", label: "Code owner" },
    { mode: "developer", label: "Developer" },
  ];
  return (
    <div id="preview-as" className="flex flex-col items-center gap-2">
      <span className="text-sm font-medium text-muted">Preview this page as</span>
      <div role="group" aria-label="Preview this page as" className="flex rounded-xl bg-chip p-1">
        {opts.map((o) =>
          o.mode === current ? (
            <span key={o.mode} aria-current="true" className="flex min-h-11 items-center rounded-lg bg-card px-6 font-semibold text-ink border border-line">
              {o.label}
            </span>
          ) : (
            <Link key={o.mode} href={previewHref(base, sp, o.mode)} scroll={false} className="flex min-h-11 items-center rounded-lg px-6 font-medium text-blue-fg">
              {o.label}
            </Link>
          ),
        )}
      </div>
    </div>
  );
}
