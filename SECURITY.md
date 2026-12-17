# Security policy

Stage Director decides who can put code live, so security reports are taken seriously.

## Reporting a vulnerability

Please **do not open a public issue**. Report it privately through GitHub: on this repository's **Security** tab, choose **Report a vulnerability**. Include what you found, how to reproduce it, and what an attacker could do with it.

You'll get a reply within a few days. Once a fix is released, you're welcome to be credited in the changelog.

## Supported versions

Fixes go into the latest release. Stage Director is 0.x: please upgrade to the newest version before reporting.

## In scope

- Getting around the code-owner approval for the last stage (live)
- Starting, approving or rolling back a deploy without the right GitHub role
- Leaking tokens, secrets or deploy credentials (dashboard, workflow, runner)
- Workflow or runner changes that let untrusted code reach a stage's secrets
