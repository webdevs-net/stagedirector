# Who Stage Director is for

Stage Director helps the people who answer for what reaches production, and the people who ship to it often. Find your role below. [Back to the README](../README.md).

## Who decides what goes live

**Engineering Manager, Director of Engineering.** You are responsible for a team that ships fast without outages. Stage Director shows what is waiting, lets you (or a code owner you name) approve the exact version that goes live, and keeps a record of who did what.
*Why you'd like it:* live is locked to named people, and nothing reaches it on a quiet yes from a script.

**VP of Engineering, CTO.** You care about delivery risk and accountability across many projects.
*Why you'd like it:* one screen for every site and stage, the same approval rule everywhere, and a written record you can point to.

**Technical Lead, Staff Engineer.** You review the code and are the code owner.
*Why you'd like it:* you approve one commit. Anything newer needs a new approval.

**Release Manager, Release Engineer.** You run the go-live process.
*Why you'd like it:* a go-live check before anything leaves, one run at a time, a log of every step, and undo.

## Who ships and keeps it running

**Software Developer.** You update staging all day and don't want to ask permission for it, or to be the person who broke live.
*Why you'd like it:* staging is yours; live asks a code owner. A mistake on staging stays on staging.

**DevOps, Platform Engineer, Site Reliability Engineer.** You own the deploy scripts, runners and rollback.
*Why you'd like it:* a backup before every push, a smoke test after it, and the last good version put back when the test catches a failure. Your own deploy script keeps doing the deploying.

**On-call Engineer.** At 2 a.m. you need to know what changed, who changed it and how to undo it.
*Why you'd like it:* the history answers all three, and undo is one click.

## Who runs many sites or clients

**Agency Owner, Technical Director.** Your small team looks after many client sites, and a junior must not be able to push to a client's live site.
*Why you'd like it:* grouped projects, a live lock, and a record to show the client.

**Freelance Developer, Small Studio Lead.** You run client sites on your own.
*Why you'd like it:* a safety net and an audit trail without hiring a release process.

**WordPress and Web Hosting Maintainer.** You update plugins and content on hosted sites.
*Why you'd like it:* staging first, backups, and the option to push only the pages and posts you choose.

## Who needs assurance without deploying

**Product Manager, Product Owner.** You want to see what is on staging before users do.
*Why you'd like it:* every change in plain English, with links to see it on staging and on live.

**Content or Marketing Lead.** You want chosen pages and posts on the live site without waiting for a developer.
*Why you'd like it:* push content with a preview, a tick on every row and a backup first. A code owner presses the last button.

**QA Lead.** You check staging and want a clear point where it becomes live.
*Why you'd like it:* staging, approval and go-live are separate steps you can see.

**Security, Compliance or Risk Lead.** You want approvals tied to a named person.
*Why you'd like it:* scripts, bots and AI helpers can ask but never approve, and every update, approval, pin and undo is recorded. (Stage Director is not a compliance certification; it gives you the approvals and the record.)

## Who has no second pair of eyes

**Founder, Solo CTO.** You are the manager, the developer and the on-call engineer.
*Why you'd like it:* guardrails that act as the second person who says "are you sure?"

## Where to start

The best first users are engineering managers, agency owners and release managers: they feel the "someone broke live" pain most and can adopt a tool. Developers and DevOps engineers are usually the ones who recommend it.

Ready to try it? See the [Quick start](../README.md#quick-start) or [docs/SETUP.md](SETUP.md).
