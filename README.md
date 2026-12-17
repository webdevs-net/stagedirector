<div align="center">

# <img src="public/brand/stage-director-logo-charcoal.svg" alt="" width="40" height="40" align="center"> Stage Director

### Nothing reaches live until the right person says yes.

**Every push saves a backup first, and every push can be undone.**
**Approve this exact version: anything newer needs a new yes.**
**Every change in plain English, before it goes anywhere.**

**The safety layer between your engineers and production.**
Built for engineering managers: your team moves fast on staging, you decide what goes live, and every change is approved, recorded and reversible.

Code moves **local → staging → live** with big, plain-English buttons. Developers can update staging; only code owners can approve and put anything live. Every push is backed up first, and every push can be undone. Every site, every stage, one calm screen.

*Works with any stack: your own deploy script does the deploying (WordPress, a Node app, containers, a static site) and Stage Director adds the approvals, backups, checks and record. Proven end to end on real production projects, from local to staging to live, including backups and rollback.*
Safety on rails, so your team can go fast.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/home-dark.png"><img src="docs/screenshots/home.png" alt="Stage Director home screen: every project with its stages and a Waiting on you banner" width="900"></picture>

<sub>Self-hosted · Runs on GitHub Actions · Works on your phone · Light and dark themes follow your system</sub>

**Under the hood:** Next.js + React · GitHub Actions on your own runner · GitHub as the database (Deployments, statuses, refs) · code-owner live lock · cached, budgeted GitHub API with a counting connection pool · Claude-written update summaries
<br>→ **[The technology behind Stage Director](docs/TECHNOLOGY.md)**

</div>

---

## New in 0.7.3

- **Rows by name.** "What differs now" lists the changed rows by title, such as "Newest Gallery", not by id number.
- **Screenshots with the browser you have.** The review pictures taken after a deploy use whatever Chrome or Chromium the runner has, Macs included, with no Playwright to install.

## New in 0.7.2

- **Up to date the moment a run ends.** A pin shows in the run window, and the page shows the result as soon as any run finishes.
- **Says what it's waiting for.** A run held behind another one says so: "Waiting for the content apply to finish".
- **Runners start sooner.** A press asks for runners first; actions come from a local cache; a kept work folder checks out in about a second.
- **Quieter project page.** "On this computer" folds away unless it needs a look.

## New in 0.7.1

- **Pages open at once.** Project pages come straight from the cache and refresh in the background.
- **See what differs, instantly.** On a dashboard running on your own computer, Push content can show what differs between staging and live without starting a GitHub run (optional `tools.contentDiff` in `stagedirector.yml`).
- **Stop answers right away.** The button turns to "Stopping…" while GitHub ends the run, so nobody presses it twice.
- **Progress you can trust.** The content run window shows the step your site's own script reports, not a guess.
- **Runners start with the run.** On-demand runners wake when you press, not on the next minute.

## New in 0.7

- **Keep working while something runs.** No more "Busy" cover over the page. Press any button while a run is going and yours starts right after it; the run window shows it as "Up next", with Cancel.
- **Push any kind of content.** Photos, galleries, menus, not only pages and posts, grouped by type with a tick box per group.
- **Your site's own words.** A project can name its push-content steps and say what it pushes.
- **Runners on demand.** Single-use runners start only when a job is waiting, with the project's SSH settings.
- **Every deploy in History**, including ones made outside the dashboard.
- **A calmer Overview.** Fewer banners; heads-ups that need no answer fold away.
- **A new look: charcoal and gold.** In light and dark. Warnings are rust, so they never look like the gold brand.
- **A card for every stage you press.** Projects with more than three stages get a card and an update button for each one in between.

All changes are in the [changelog](CHANGELOG.md).

## New in 0.6

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-content-dark.png"><img src="docs/screenshots/overview-content.png" alt="The Content card on a project Overview: 5 pages and posts changed on staging, not on live, with one Review and push content button" width="900"></picture>

<sub>Sample data. The Content card on a project's Overview.</sub>

- **Push content, with a tick on every row.** Tick the rows you want; back up the ones you change. Move pages and posts from staging to live, see what would unpublish, and every changed row is backed up first.
- **Guided from the Overview, with an automatic preview.** One button, Review and push content. A preview is made by itself after each staging deploy, then three steps: preview, choose rows, apply.
- **Queue instead of locked buttons.** Press a button while something runs? It waits its turn. Nothing locks you out, and tick boxes never lock.
- **Fail loudly, with the reason.** Failures say so out loud. A stopped or failed run is shown in red with why, a link to the run, and whether anything was written to live. A disabled button always says why.
- **One-run Put live with the go-live check.** Code and ticked content go live in a single run, after the go-live check. **Projects must copy the regenerated [`engine/workflow/stagedirector-full.yml`](engine/workflow/stagedirector-full.yml) into their repo to get push content.**

<table>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/content-review-dark.png"><img src="docs/screenshots/content-review.png" alt="Review page with rows ticked, including a will-unpublish group"></picture><br><sub><b>Choose rows</b>: a tick on every row, and rows that would unpublish in their own group</sub></td>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/content-result-dark.png"><img src="docs/screenshots/content-result.png" alt="Result page: Written to live site, the rows and the backup"></picture><br><sub><b>Result</b>: what was written, and where the backup is</sub></td>
</tr>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/content-queued-dark.png"><img src="docs/screenshots/content-queued.png" alt="A preview queued behind a running update, with Cancel queued"></picture><br><sub><b>Queued, not locked</b>: your press waits in line and can be cancelled</sub></td>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/content-failed-dark.png"><img src="docs/screenshots/content-failed.png" alt="A failed apply in red, with the reason and nothing was written to live"></picture><br><sub><b>Fail loudly</b>: the reason, the run link, and whether anything was written</sub></td>
</tr>
</table>

<sub>All screenshots are sample data. Stage Director follows your system's light or dark theme, and so do these pictures.</sub>

Details: [CHANGELOG](CHANGELOG.md).

---

## How a change gets live

```
 local  ──▶  staging  ──▶  review + approve  ──▶  go-live check  ──▶  live
 your work    updates by     a code owner          read-only          code and ticked
 (a branch)   itself         approves that         dry run            content, backed up
                             exact version                            first, one run
```

---

## Why it exists

Stage Director started with one frustration: GitHub Actions running blindly on a remote machine, taking a long time, and billing for minutes that didn't need to be paid for, when the same work could run locally. So the deploy work runs on your own runner by default. You pay GitHub for none of those minutes, a run starts only when a person presses a button or when main changes, and the same screen shows approvals, backups and undo.

---

## Quick start

```bash
npm install
```

```bash
STAGEDIRECTOR_DEV_LOGIN=you npm run dev
```

Open http://localhost:53100. Without GitHub credentials it runs on **sample data**. To connect real projects, follow **[docs/SETUP.md](docs/SETUP.md)**.

---

## Who it's for

- **Engineering managers and directors**: decide what goes live, with an approval and a record for every push.
- **Release managers and DevOps**: a go-live check, backups, one run at a time, and undo.
- **Agency owners and studios**: many client sites, and nobody can push to a client's live site by accident.
- **Developers**: move fast on staging; a mistake there stays there.
- **Business owners, marketing heads and product owners**: you don't need to read code. You see every change in plain English, and the people you trust approve what goes live.
- **Content and marketing leads**: preview and choose pages and posts; a code owner presses the last button today. A separate content-owner role is planned ([issue](https://github.com/webdevs-net/stagedirector/issues/74)).

→ **[Who Stage Director is for, in full](docs/WHO-IT-IS-FOR.md)**

---

## Roles

- **Viewer:** can look.
- **Developer:** can update staging, preview content, and ask for live.
- **Code owner** (listed in the project's `CODEOWNERS`): can approve a version, put it live, and apply content to live.
- **Content owner:** planned, so content people can push pages and posts without being code owners. [Follow the issue](https://github.com/webdevs-net/stagedirector/issues/74).

Scripts, bots and AI helpers can ask. Only a person can approve.

---

## The Saturday call

A developer pushes to a client's live site on Friday and logs off. On Saturday the client calls: something is broken, the developer can't be reached, nobody can say what changed, and you spend the weekend calming people down.

With Stage Director the same Friday goes differently. The developer can update staging as much as they like, but live needs a code owner to approve that exact version. If something still slips through, a code owner undoes it in one click from the backup taken before the push, and the history shows who changed what and when, so the client gets an answer in minutes.

**Forget the Saturday call.** Your developers move fast. Your live site moves only when you say so. Be the Stage Director, whether you are an engineering manager, a marketing head or a business owner with no programming background: you handle it with ease, because the resilience is already in the pipeline.

---

## Ship on a Friday. Sleep on a Friday.

Sites go down when unfinished work slips onto the live site, or when someone fixes a file on the server and the next deploy quietly wipes it out. Stage Director makes the safe path the easy one. **Staging first. Live only on purpose.** A mistake on staging is a lesson; a mistake on live is an outage, and Stage Director keeps them apart.

| | |
|---|---|
| 🧭 **See everything at a glance** | 5 sites or 50: what's on each stage, what's waiting, and what needs you. |
| 🔘 **Buttons, not terminals** | "Update staging from main." "Put 4 changes on the live site?" No jargon, no SSH. |
| 🔐 **Live is locked** | Only a person listed as a code owner can approve and push live. Scripts, bots and AI helpers can ask; only a person can approve. |
| 🛟 **A safety net under every push** | A bad push undoes itself. Site stops loading? Stage Director puts the last good version back (when the project's smoke test catches it). |

---

## All your sites, one screen

> *"What's waiting on me?" Answered before your coffee cools.*

Projects are grouped by client, with a coloured bar for each stage, starred favourites, search and filters. The **Waiting on you** banner adds up what's ready for live, what's out of sync, which checks failed, and which requests need a yes.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/home-dark.png"><img src="docs/screenshots/home.png" alt="Home screen with grouped projects" width="900"></picture>

---

## Every change, in plain English

> *Know what you're shipping, not just which commit.*

Each project page puts everyday work up front: your branch on the left, staging on the right, one big button between them. Below that, every change sitting on staging but not on the live site yet gets a title and a summary anyone can read, with **See on staging** and **See live now** buttons side by side.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/project-dark.png"><img src="docs/screenshots/project.png" alt="Project page for Example Site with banners and everyday work" width="900"></picture>

Banners say what needs attention before it turns into a problem:

- **Out of sync**: someone changed a file on the live server directly. Stage Director spots it before a deploy overwrites it.
- **Staging is ready to look at**: changes are waiting for a review.
- **Claude asks**: an AI assistant can *ask* to update staging, and a person says **OK, do it** or **Decline**.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/banners-dark.png"><img src="docs/screenshots/banners.png" alt="All banner types" width="900"></picture>

---

## Going live, on purpose

> *The live button tells you exactly what will happen. Then it waits for the right person.*

Before anything reaches visitors there is a go-live check, and Stage Director shows the list of changes, warns about files edited on the server, and explains what kind of update it will be. It won't go until a **code owner has approved that exact version**. Anything newer needs a fresh approval.

<table>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/review-dark.png"><img src="docs/screenshots/review.png" alt="Review and approve screen"></picture><br><sub><b>Review and approve</b>: before and after for each change, then the to-do list for live</sub></td>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/live-dark.png"><img src="docs/screenshots/live.png" alt="Put 4 changes on the live site?"></picture><br><sub><b>Put it live</b>: what changes, who sees it, and how to undo</sub></td>
</tr>
</table>

Your developers move fast; your live site moves only when you say so. **Developers** see the same steps with **Ask a code owner**. Live stays locked for them, and that rule is checked inside the deploy workflow itself, not just hidden in the UI.

---

## Watch it happen, or walk away

> *A progress bar you can actually read.*

Checking what changed → saving a backup → copying files → making sure the site still loads. Leave the page if you like: a small window follows you around with the progress and a **Stop** button. While a run is going, the project dims so nobody starts a second one by mistake.

<table>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/updating-dark.png"><img src="docs/screenshots/updating.png" alt="Updating staging progress page"></picture><br><sub><b>Progress</b>: four friendly steps, with the technical log one click away</sub></td>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/running-dark.png"><img src="docs/screenshots/running.png" alt="Project dimmed while a run is in progress, with the floating run window"></picture><br><sub><b>One run at a time</b>: the project dims and the run window keeps you posted</sub></td>
</tr>
</table>

---

## A toolbox for the jobs in between

> *Everything you used to SSH in for.*

Clear the cache, save a backup, copy live to staging, update plugins. Plus the switches that keep you safe: **Safety net**, **Sync check**, **Site watch** and **Quiet hours** (no live updates outside working hours).

<table>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/toolbox-dark.png"><img src="docs/screenshots/toolbox.png" alt="Toolbox"></picture><br><sub><b>Toolbox</b>: one-click maintenance jobs</sub></td>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/history-dark.png"><img src="docs/screenshots/history.png" alt="History"></picture><br><sub><b>History</b>: who did what, when, with a link to the full log</sub></td>
</tr>
</table>

---

## Deploy from the couch

> *Every screen works at phone width, with thumb-sized buttons.*

<table>
<tr>
<td><img src="docs/screenshots/home-phone.png" alt="Home on a phone" width="200"></td>
<td><img src="docs/screenshots/project-phone.png" alt="Project on a phone" width="200"></td>
<td><img src="docs/screenshots/live-phone.png" alt="Put it live on a phone" width="200"></td>
<td><img src="docs/screenshots/updating-phone.png" alt="Updating on a phone" width="200"></td>
</tr>
</table>

---

## Everything in the box

| | |
|---|---|
| 🗂️ **Many projects** | Every site in one place, grouped by client, with search, filters and stars |
| 🚦 **Stages in order** | local → staging → live. Nothing reaches live without passing through staging first |
| 🔐 **Code-owner live gate** | Only people listed in the project's `CODEOWNERS` can approve and push live |
| ✅ **Approve this exact version** | An approval covers one commit. Anything newer needs a new approval |
| 🤖 **AI asks, people decide** | AI assistants can request a staging update. A person always presses OK |
| 🛟 **Safety net** | A safety net under every push: backup first, the last good version back if the site stops loading (when the smoke test catches it), one-click undo afterwards |
| 💾 **Save a backup** | One-click off-site backup (e.g. UpdraftPlus to Backblaze) |
| 🔎 **Sync check** | Flags files changed on the server outside git before they get overwritten |
| 📌 **Pin a stage** | Freeze staging or live so nothing moves until you unpin |
| 🌙 **Quiet hours** | No live updates outside the hours you choose |
| 🧾 **Activity record** | A written record of who pushed what, and when: every update, approval, pin and undo. Know in a minute what changed, who changed it, and how to undo it. |
| 💻 **Local mode** | See your uncommitted files and unpushed commits next to staging |
| 📱 **Phone-friendly** | Every screen, every button |

---

## Yours, not rented

- **Self-hosted.** Runs in Docker on your own server, reachable only over your private network (e.g. Tailscale). No public port.
- **Built on GitHub Actions, on your own machines, so it costs less.** Buttons start ordinary workflow runs on your own self-hosted runners, so the work happens on hardware you already own instead of on GitHub's metered machines. GitHub's machines are used only when a project opts in. The dashboard never holds your hosting keys; they stay in GitHub Environments.
- **Works with what you have.** Each project brings its own deploy script, whether that's WordPress on shared hosting, a Node app or a static site. Add a small `stagedirector.yml` and a workflow file, and it shows up on the dashboard.
- **No per-seat pricing.** It runs on your server, under your control.

---

## Single-use runners: nothing sits idle

Runners can start only when there is work. A small launcher on the runner machine checks GitHub about once a minute. When a job is waiting for one of its labels, it starts a fresh runner with a single-use (just-in-time) config. That runner takes that one job, exits and is removed. Between jobs no runner process runs and none is registered on GitHub.

- **One job, then gone.** Every job gets a clean runner: nothing left over from the last run, no saved registration on disk. A runner that never gets a job is stopped and removed from GitHub after a few minutes.
- **Two kinds.** A Docker runner is a `docker run --rm` of the `stagedirector-runner` image (`engine/compose/`), with memory, CPU and process limits, capabilities dropped and no Docker socket. A native runner runs on the host itself, for jobs that need it (Xcode, code signing), at background priority.
- **Host aliases come with it.** Each project's SSH `config` and `known_hosts` folder is mounted into the runner and installed before the job starts, so deploy scripts can use aliases such as `ssh hostinger`. Private keys never live on the runner machine: the job gets the key from its GitHub Environment secret, and the live key only after a code owner approves.
- **The dashboard still sees it.** Because nothing is registered between jobs, the launcher writes the labels it serves to `~/.stagedirector/ondemand.json`. While that file is fresh, those labels count as an online runner ("on demand"), so runs start and the runner check stays green. A stale file means the launcher stopped, and those labels show as offline again.
- **Start on a press, with no checking at all.** For a runner that must not poll (for example a signing Mac), list its start script in `~/.stagedirector/starters.json`: `{"version":1,"repos":{"owner/repo":{"label":"/abs/path/start.sh"}}}`. When a person presses a stage on that `runner:` label, the dashboard queues the run and then runs the script once; the script waits for its job, runs one single-use runner and exits. The label counts as online ("starts when you press"). Only presses in this dashboard start it, and only while it runs on that machine.
- **Always-on runners still work.** A registered runner (`docker compose up -d` in `engine/compose/`) counts as before. Use one for a project whose jobs must start without waiting the up-to-a-minute for the launcher.

The heartbeat file format, the always-on setup and troubleshooting are in [`engine/runner/README.md`](engine/runner/README.md).

---

## Try it in a minute

```bash
npm install
```

```bash
STAGEDIRECTOR_DEV_LOGIN=you npm run dev
```

Open http://localhost:53100. Without GitHub credentials it runs on **sample data** (what you see in these screenshots), and every button works.

To refresh the screenshots, start the demo on port 53110 and run `node scripts/screenshots.mjs`.

**Ready for real projects?** See **[Setup and internals](docs/SETUP.md)**: how it works, adding a project, running it on a server, tests, and the GitHub rate-limit budget.

## License

[MIT](LICENSE). Free to use, change and share.
