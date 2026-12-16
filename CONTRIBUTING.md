# Contributing to LeetSensei

LeetSensei is a proprietary, source-available project. The repository remains
public so users can inspect it and install the extension while official
browser-store distribution is being prepared. Public visibility does not mean
that new contributions are automatically licensed for unrestricted reuse.

## Contributions by invitation

Work on the proprietary codebase is limited to contributors invited by the
project owner. Before any contribution is merged, the contributor must
complete and sign the project's separate Individual Contributor Copyright
Assignment (see [docs/CLA.md](docs/CLA.md)), or another written agreement
approved by the project owner.

A GitHub username, commit attribution, pull request, or informal message is
not a substitute for a signed agreement. Do not submit code until the
ownership terms have been agreed in writing.

## Development expectations

For approved contributors, the existing engineering standards remain in
force:

- Only Accepted LeetCode submissions may be uploaded.
- Never overwrite or delete a user's file silently.
- Never rewrite branch history or force-push.
- No telemetry, analytics, or new network destinations without an explicit
  project decision.
- No secrets in the bundle, logs, tests, or repository.
- Never claim a result that was not verified.
- Add tests for behaviour changes and regression tests for bug fixes.
- Keep core logic pure; put I/O in the appropriate adapters and service layers.
- Respect the module boundaries documented in
  [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Development setup

    git clone https://github.com/ADxSD-143/LeetSensei.git
    cd LeetSensei
    npm ci --include=dev
    npm run verify

Other useful commands:

    npm run format
    npm run lint
    npm run typecheck
    npm test
    npm run test:watch
    npm run build -- --watch

Load dist/chrome or dist/firefox in a local browser for approved development
and testing. See [docs/INSTALLATION.md](docs/INSTALLATION.md).

## Pull requests

Only invited contributors with an executed written agreement may submit
implementation pull requests. Include the purpose, tests run, results,
screenshots for UI changes, and any compatibility, permission, migration or
security implications.

## Security issues

Do not open a public issue for vulnerabilities. Follow
[docs/SECURITY.md](docs/SECURITY.md#reporting-a-vulnerability).
