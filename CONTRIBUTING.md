# Contributing to Stage Director

Thanks for helping. Stage Director is a deploy dashboard: code moves local → staging → live through GitHub Actions, and only code owners can put anything live. Small, focused pull requests are the easiest to review.

## Run it locally

```bash
npm install
```

```bash
STAGEDIRECTOR_DEV_LOGIN=you npm run dev
```

Open http://localhost:53100. Without GitHub credentials it runs on sample data, and every button works. For real projects, see [docs/SETUP.md](docs/SETUP.md).

## Before you open a pull request

CI runs these on every pull request; run them first:

```bash
npm run lint && npm run typecheck && npm test && npm run build
```

Browser tests (Playwright):

```bash
npm run e2e
```

## Ground rules

- **Branches:** open pull requests against `main`. `dev` and `live` are protected stage branches; never push to them directly.
- **Changelog:** every pull request adds a line under **Unreleased** in [CHANGELOG.md](CHANGELOG.md), in plain words: what changed and whether projects need to do anything.
- **Live stays human:** approval for the last stage is a code owner's action. No script, test or bot may approve or push live by itself.
- **No inbound calls:** the dashboard reads GitHub by polling the API and is reached only over a private network. Don't add webhooks or anything that needs a public port.
- **Look:** use the colour tokens in `src/app/globals.css`, not raw hex values. Sentence-case labels, calm and quiet.
- **Package manager:** npm.

## Reporting bugs and ideas

Use the issue templates. For anything security-related, don't open a public issue: see [SECURITY.md](SECURITY.md).

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE), and to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
