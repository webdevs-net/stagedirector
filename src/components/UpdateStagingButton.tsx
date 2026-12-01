"use client";

import { ActionButton } from "./ActionButton";
import { Icon } from "./ui";

export function UpdateStagingButton({ repo, stageId, label }: { repo: string; stageId: string; label: string }) {
  return (
    <ActionButton act="run" repo={repo} stageId={stageId} kind="update" className="min-h-[60px] w-full rounded-xl bg-blue text-[21px] text-white ">
      <Icon name="refresh" size={24} /> {label}
    </ActionButton>
  );
}
