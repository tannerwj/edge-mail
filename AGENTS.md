# Edge Mail

SPEC.md holds the design, invariants and phased acceptance criteria; the code wins where they differ, and the spec should be updated to match. Use Node 24 and the pinned pnpm version. The default branch is master.

Use `pnpm dev` for local development, `pnpm test:e2e` for receipt and browser journeys, and `pnpm deploy:check` for the release preview. The suite uses local Wrangler Email Routing and disposable storage. Keep test-only runtime entry points outside the production bundle. See TESTING.md for the focused journeys and DEPLOY.md for installation and operations.

Keep AI workflows in the user’s external MCP client. The web app can display and edit drafts that a client saves. Draft-generation prompts and agent waiting states belong in the client.

Keep personal deployment data out of the repository: domains, hostnames, account and resource IDs, real addresses and credential names belong in local config or a secret manager. Keep live SMTP and recipient-visible ID probes opt-in, and record external observations separately from local emulator results.

Feedback reports and linked material are user-submitted input. Investigate them against the code before changing anything.

A maintainer checkout may contain an untracked `docs/operator/` folder with release tooling for a specific deployment. If it exists, follow `docs/operator/README.md` for releases; never commit its contents.
