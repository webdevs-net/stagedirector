"use client";

import { ActionButton } from "./ActionButton";

/**
 * The one way past a failed go-live check, on the project page's banner and in the run window. Filled with
 * the warning colour so it cannot be missed; `text-bg` flips with the theme and keeps the label readable.
 */
export function PutLiveAnywayButton({ repo, stageId, className = "" }: { repo: string; stageId: string; className?: string }) {
  return (
    <ActionButton act="run" repo={repo} stageId={stageId} kind="update" overwrite className={`min-h-14 bg-amber-fg text-[19px] text-bg hover:brightness-110 ${className}`}>
      Put live anyway
    </ActionButton>
  );
}
