"use client";

import { ActionButton } from "./ActionButton";
import { Icon } from "./ui";

export function UpdateStagingButton({ repo, stageId, label, quiet = false }: { repo: string; stageId: string; label: string; /** Staging already matches the branch: grey, smaller, still usable to update again. */ quiet?: boolean }) {
  return (
    <ActionButton act="run" repo={repo} stageId={stageId} kind="update" className={quiet ? "min-h-14 w-full rounded-xl bg-chip text-[17px] text-soft" : "min-h-[60px] w-full rounded-xl bg-blue text-[21px] text-white "}>
      <Icon name="refresh" size={quiet ? 20 : 24} /> {label}
    </ActionButton>
  );
}
