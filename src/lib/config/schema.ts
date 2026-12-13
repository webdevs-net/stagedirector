import { z } from "zod";
import type { ProjectConfig } from "@/lib/types";

const stageId = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, "stage id must be lowercase letters, digits or dashes");

export const stageSchema = z
  .object({
    id: stageId,
    name: z.string().min(1),
    url: z.string().url().optional(),
    pushers: z.enum(["developers", "code-owners", "none"]),
    trigger: z.enum(["auto", "manual"]),
    deploy: z.string().min(1).optional(),
    rollback: z.string().min(1).optional(),
    status: z.string().min(1).optional(),
    smokeTest: z.array(z.string().startsWith("/")).optional(),
    // The label of one of the owner's own self-hosted runners (the normal path).
    // "github" = opt in to a GitHub-hosted machine.
    runner: z.string().min(1).optional(),
  })
  .strict()
  .refine((s) => s.pushers === "none" || !!s.deploy, {
    message: "a stage people can push to needs a deploy command",
    path: ["deploy"],
  });

export const projectConfigSchema = z
  .object({
    version: z.literal(1),
    name: z.string().min(1),
    group: z.string().min(1).optional(),
    kind: z.string().min(1).optional(),
    branch: z.string().min(1).default("main"),
    stages: z.array(stageSchema).min(1),
    tools: z
      .object({
        clearCache: z.string().min(1).optional(),
        syncCheck: z.string().min(1).optional(),
        copyLiveToStaging: z.string().min(1).optional(),
        snapshot: z.string().min(1).optional(),
        preflight: z.string().min(1).optional(),
        pushContent: z
          .object({
            preview: z.string().min(1),
            apply: z.string().min(1),
            description: z.string().min(1).max(300).optional(),
            previewSteps: z.array(z.string().min(1).max(120)).min(1).max(12).optional(),
            applySteps: z.array(z.string().min(1).max(120)).min(1).max(12).optional(),
          })
          .strict()
          .optional(),
        // Instant "what differs now" for the Push content page: run on the dashboard's own machine
        // (local mode only), never by a workflow. fetch copies small fingerprint files here; compare
        // reads them and prints JSON (engine/contract.md, tools.contentDiff).
        contentDiff: z
          .object({
            fetch: z.string().min(1),
            compare: z.string().min(1),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
    liveTodo: z.array(z.string()).optional(),
    checks: z
      .array(
        z
          .object({
            name: z.string().min(1),
            pages: z.array(z.string().startsWith("/")).min(1),
            expect: z.string().min(1).optional(),
            forbid: z.array(z.string().min(1)).optional(),
            stages: z.array(stageId).optional(),
          })
          .strict(),
      )
      .optional(),
    noDowntime: z.boolean().optional(),
    // Where "Check rules" runs. Left out = "self-hosted" (a runner labelled sd-gate);
    // "github" = opt in to GitHub's machines.
    gateRunner: z.enum(["github", "self-hosted"]).optional(),
    type: z.enum(["site", "app"]).optional(),
    host: z.literal("none").optional(),
    timeoutMinutes: z.number().int().min(5).max(360).optional(),
  })
  .strict()
  .superRefine((cfg, ctx) => {
    const seen = new Set<string>();
    cfg.stages.forEach((s, i) => {
      if (seen.has(s.id)) {
        ctx.addIssue({ code: "custom", message: `duplicate stage id "${s.id}"`, path: ["stages", i, "id"] });
      }
      seen.add(s.id);
    });
    const last = cfg.stages[cfg.stages.length - 1];
    if (cfg.stages.length > 1 && last.pushers === "developers") {
      ctx.addIssue({
        code: "custom",
        message: "the last stage must be pushed by code owners (or nobody)",
        path: ["stages", cfg.stages.length - 1, "pushers"],
      });
    }
  });

// Compile-time check that the schema output fits the shared type.
type Parsed = z.infer<typeof projectConfigSchema>;
export const _typecheck: (p: Parsed) => ProjectConfig = (p) => p;
