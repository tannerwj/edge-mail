# Verify an installation

Use Node 24 and the pnpm version in package.json. Install dependencies from the lockfile, install Chromium with `pnpm exec playwright install chromium`, then run `pnpm deploy:check`, `pnpm test:e2e` and `pnpm size`. The suite starts disposable local Workers and storage. The mail provider captures outbound mail. Fixtures and test-only identity bindings live outside the deployed entry point.

The browser journeys cover a mailbox owner importing zones, an editor composing a reply, a reader opening shared mail, a domain administrator managing scoped addresses, an invited person losing access, and a connected agent requesting consent. Recovery checks cover deletion, restore and replay. Desktop and phone views are both exercised.

Run `node tests/route-undo.mjs` for the operator rollback journey against a disposable Cloudflare CLI fixture. After `pnpm build`, run `node tests/workspace-improvements.mjs` for concurrent approval edits, mail CLI commands, attention navigation, workspace search filters, grouped delivery notices on desktop and phone, opening Settings after the tab’s build assets retire, a resumed multipart upload and background indexing with the browser closed.

## Mailbox persona checks

| Role                   | Browser task                                                                                        | Expected outcome                                                                                                                                   |
| ---------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| First-time owner       | Follow the setup link from an empty workspace and add a domain.                                     | The receiving-domain form is one click away and accepts the new domain.                                                                            |
| Delegated domain admin | Open an empty workspace and create a mailbox for an assigned domain.                                | Setup opens the mailbox form and the new address appears among the managed mailboxes.                                                              |
| Shared reader          | Recover from an unavailable bookmark, open a message on a phone, then try a search with no matches. | The bookmark leads back to accessible inboxes. The message shows read-only access. Clearing the search restores the same mailbox and its messages. |
| Shared editor          | Mark a message read, reverse it, then mark the selection read.                                      | The sidebar unread count follows each change without a page reload.                                                                                |

These tasks run in `pnpm test:e2e` with synthetic identities and disposable mailbox contents.

### Persona and phone passes

Run `pnpm build && node tests/usability-personas.mjs` for ten browser workflows on disposable mailboxes, from a single inbox to fourteen mailboxes with repeated display names, shared permissions and sidebar sync across two browser contexts. For the phone pass, run `pnpm exec playwright install webkit`, then `pnpm build && EDGE_MAIL_WEBKIT=1 node tests/usability-personas.mjs`. It uses Chromium and WebKit touch emulation at 320, 390 and 430 px.

To explore a populated workspace by hand, run `pnpm build && node scripts/demo-workspace.mjs`. It starts a local instance with four mailboxes across two domains and sample mail in every folder, prints the URL and stops on Ctrl-C.

### Inbox and conversation paging

After `pnpm build`, run `node tests/inbox-pages.mjs` to check cursor ties, grouped
search, individually snoozed replies and mailbox isolation. The fixture includes
a conversation whose only unread reply falls beyond the first 100 messages.

### Scheduled-send retries

[docs/verification/schedule-retries](docs/verification/schedule-retries/README.md) holds a model-checked proof that a retried reschedule cannot move a send after a later edit, and the matching HTTP regression `node tests/schedule-retries.mjs`.

### Calendar and protected mail

After building the browser assets with `pnpm build`, run `node tests/calendar-invites.mjs` and `node tests/protected-mail.mjs` to repeat the two new journeys on disposable local storage. The calendar test uses normalized vendor samples and verifies captured iTIP MIME. The protected-mail test opens the isolated reader without app credentials, exercises the attempt limit and lifecycle, and checks requests, logs, and persisted bytes for the test password and private text.

After installing, sign in as the owner, connect one unused recipient and send a fictional receipt to it. Open it from a second device, inspect Delivery details and download an attachment. Send one reply to an address you control and inspect its actual From, Reply-To, Message-ID and delivery outcome. Record these provider observations separately from local captures. Recheck a shared mailbox with a reader account and confirm that its compose and administrative controls are unavailable.

With rclone installed, `pnpm test:backup` uses a loopback S3 service and disposable buckets. It verifies recovery metadata, private Bcc, a deletion after the first copy, and refusal to publish a snapshot with a corrupt part.
