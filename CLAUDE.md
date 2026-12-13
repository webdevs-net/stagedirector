# Stage Director

A friendly, multi-project deploy dashboard: code moves local → staging → live,
and only code owners can put anything live. Next.js (App Router, TypeScript,
Tailwind) on top of self-hosted GitHub Actions runners.

- Plan: https://claude.ai/artifact/LKsrQzYKAcVXz4BhgWHJcv
- Mockups: https://claude.ai/artifact/UvM8iRL9AvZdk9ro2VizbM
- Shared types: `src/lib/types.ts`. Project config: `stagedirector.yml` (see `examples/`).

## Hosting and access
- Runs on ovh1 at `stagedirector.webdevs.net` (exact name to confirm), reachable **only over Tailscale**. No public port, no public DNS record pointing at it.
- Two locks: Tailscale (only tailnet devices reach it) + GitHub sign-in (who you are, and your role from CODEOWNERS).
- Nothing may depend on inbound calls from the internet: no GitHub webhooks into the dashboard. Read state by polling the GitHub API; the runner only makes outbound connections.
- GitHub sign-in: OAuth app "Stage Director" owned by `netdevs-net` (https://github.com/settings/applications/4034040), client ID `Ov23liJNAQW9rZSh7Nyb`. Callbacks: `https://stagedirector.webdevs.net/api/auth/callback/github` and `http://localhost:3100/api/auth/callback/github`. The client secret is generated and stored by the owner only (never in git or chat).
- HTTPS via Tailscale (`tailscale serve` / a cert for the tailnet name) or a DNS-challenge cert for the webdevs.net name.

## Rules
- The dashboard never talks to hosting directly. Buttons start GitHub workflow runs; status, logs and history come from the GitHub API.
- Approval for the last stage is a person's action by a code owner (from the project's CODEOWNERS). No script, test fixture or AI session may approve or push live by itself.
- Never change a real server (ovh1, Hostinger) or a live site from this repo's work without the owner's explicit OK. Write setup scripts and docs; do not run them against servers.
- Package manager: npm (no pnpm on this Mac).

## Folder ownership (parallel sessions)
- `src/app/**`, `src/components/**`, `src/lib/mock.ts` — UI
- `src/lib/github/**`, `src/lib/config/**`, `src/lib/auth/**`, `src/app/api/**` — data layer and auth
- `engine/**` (workflow templates, runner setup, deploy contract docs) — engine
- `src/lib/types.ts` — shared; change only by agreement, note it in docs/PLAN.md

## Versions and branches

- Version lives in `package.json`; history is in `CHANGELOG.md`. Rule while 0.x (owner, 2026-12-12; also at the top of `CHANGELOG.md`): bump the **last number** (0.7.0 → 0.7.1) for every release that needs nothing from the projects using it, fixes and features alike; bump the **middle number** (0.7.x → 0.8.0) when a release breaks something, asks projects to act (copy a new workflow file, change `stagedirector.yml`, update the runner), or the owner wants to mark a big step. Each series starts at `.0`.
- Every PR adds a line under **Unreleased** in `CHANGELOG.md`.
- Release: bump with `npm version <x.y.z> --no-git-tag-version`, move the Unreleased notes under the new number, merge to `main`, then tag `v<x.y.z>` on the merge commit and publish a GitHub release from the changelog section.
- Branches: `dev` for everyday work, `main` by pull request only (checks must pass), `live` by pull request only. Nobody pushes to `live` directly. Never force-push or delete these branches.

## Look
Walk-of-fame palette (owner, 2026-11-23, "palette C"): warm background #f4f1ea, charcoal text #1c1c1e, muted #5f5a52. Gold #8a6a0e / #f7f0dc (tokens `teal-*`) for good and live; charcoal #2c2c2e / #ebe7de (tokens `blue-*`) for actions and running; rust #a8431a / #fcede4 (tokens `amber-*`) only for warnings, so warnings never look like the gold brand. Dark mode: near-black #121214 with gold #e8c547. Sign-in page and favicon use "palette A": gold #e8c547 on charcoal #1c1c1e. Token names are historic; the values are what count. All colours are tokens in `src/app/globals.css` with a dark set (follows the system setting); use the tokens (`bg-card`, `text-teal-fg`, `bg-track` ...), not hex or `bg-white`. Type: IBM Plex Sans (400/500/600, no extra-bold), IBM Plex Mono for commits, branches and run numbers. Calm and quiet: 12px corners on cards, 8px on buttons, 1px hairline borders instead of shadows, tint only where something needs action, sentence-case labels (no letter-spaced capitals). Buttons ≥44px tall, details folded until opened. References behind this look: GitHub Actions run page, Webflow deployments, Linear lists.

## Brand & design system
- Approved by the owner (2026-11-20): concept B as the logo, concept D as the favicon/app icon.
- Logo: `docs/brand/stage-director-logo.svg` (director's chair, star cut into the back). Icon/favicon: `docs/brand/stage-director-icon.svg` (star in a rounded tile).
- Both are one-colour black masters; use them exactly as they are (no redrawing, cropping or rearranging). Colour comes from the palette under **Look**: charcoal #1c1c1e on light backgrounds, gold #e8c547 on charcoal.
- Brief and rejected concepts: `docs/brand/BRIEF.md`, `docs/brand/concepts/`.
- In use: `src/app/icon.svg` (gold favicon), `public/brand/stage-director-logo-gold.svg` (home header tile, sign-in page), `public/brand/stage-director-logo-charcoal.svg` (README). Not yet: lockups.
