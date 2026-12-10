import type { ProjectConfig } from "@/lib/types";

type Stage = ProjectConfig["stages"][number];

/**
 * Stages the overview has no slot for, that a person can still press.
 *
 * The overview has three slots: the first stage, one "middle" stage (the second-to-last) and the
 * last. A project with more stages between the first and the middle one (for example a Mac app and
 * its website kept in one repo) used to lose their buttons. This returns the ones people press:
 * manual, pushed by developers, with a deploy command. Auto stages run on their own and code-owner
 * stages go through the approval flow, so neither gets a card here.
 */
export function extraStages(stages: readonly Stage[]): Stage[] {
  if (stages.length <= 3) return [];
  return stages.slice(1, -2).filter((s) => s.pushers === "developers" && s.trigger === "manual" && !!s.deploy);
}
