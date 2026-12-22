# Engine

What actually moves code. The dashboard only starts runs of this workflow and reads
GitHub records.

| File | What |
|---|---|
| `workflow/stagedirector.yml` | the short file each project copies to `.github/workflows/stagedirector.yml`: its buttons, title, permissions and push branch. It calls the shared workflow, `../.github/workflows/stagedirector.yml`, which holds the jobs |
| `workflow/stagedirector-full.yml` | **generated** (`scripts/build-full-workflow.sh`): header + all jobs in one file, for a project whose repo is owned by **another organization or account**. GitHub passes a called workflow no secrets across owners (not even environment secrets), so the short file cannot deploy there. Copy it again when Stage Director changes |
| `contract.md` | what each project's deploy command must do; the live gate; records the dashboard reads |
| `runner/setup-host1.sh`, `runner/README.md` | self-hosted runner on host1 (**not run**; for the owner) |
| `compose/` | portable Docker Compose bundle: runner + ssh/rsync/gh/Wrangler/docker CLI (**not run**) |
| `kits/ssh-compose/` | forced-command SSH deploy for Docker Compose hosts (`stagedirector-remote`), for a project that opts in to GitHub's machines (`runner: github`) + Tailscale (**not installed**) |
| `kits/runner-broker/` | quiet pull-only deploys: timer starts an ephemeral runner only when a job is queued; runner talks to a per-stage deploy broker socket, never Docker (**not installed**) |
| `compose/docker-compose.ephemeral.yml` | the one-job runner container used by `kits/runner-broker` |
| `examples/example-stack/` | **Example Stack (priority)**: staging next to live on host2, test-contacts-only mail, guard, contact scrub, files to copy |
| `examples/afterword/` | **Afterword**: a first staging stage next to live on kamatera1 for a SvelteKit app whose build needs files from a private repo; live present but pushable by nobody. Files to copy, owner steps, open decisions |
| `patches/example-site-deploy.patch`, `.md` | Example Site `scripts/deploy.sh` changes (**not applied**) |

**Local first.** Every job runs on the owner's own self-hosted runners: "Check rules" and the
version check on a runner labelled `sd-gate`, each stage on the runner with its `runner:` label.
GitHub's machines only when a project opts in: `gateRunner: github`, `runner: github`, or the
repo variables `STAGEDIRECTOR_GATE_RUNNER=github` / `STAGEDIRECTOR_OBSERVE_RUNNER=github`.
A project that copied the whole workflow before it became shared keeps its old copy (and its old
bugs) until it swaps it for the short file, which calls the shared one.

Lint: `actionlint .github/workflows/stagedirector.yml engine/workflow/stagedirector.yml` (runs shellcheck on the `run:` blocks),
`shellcheck engine/runner/setup-host1.sh`.
