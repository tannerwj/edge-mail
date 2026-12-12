# Edge Mail — specification

A self-hosted email system for your own domains that runs only on Cloudflare
(Workers, D1, R2, Queues, Durable Objects, Email Routing, Email Sending). It
serves people through a web app / PWA and AI agents through MCP and a REST
API. One person runs one instance for themselves and a few trusted people, and
anyone can deploy their own from the public repo with one click.

The default outbound workload is transactional business correspondence:
replies to customer requests and updates about an existing order or service.
The inbox accepts ordinary incoming mail, including mailing lists.

This document holds the design rationale, invariants and acceptance criteria.
Phases 0–5 have shipped (§17). How to install, operate and use the app lives in
[README](README.md), [DEPLOY](DEPLOY.md), [TESTING](TESTING.md),
[ARCHITECTURE](ARCHITECTURE.md), [THREAT_MODEL](THREAT_MODEL.md),
[PRIVACY](PRIVACY.md), the [mailbox guide](docs/USING.md) and the
[CHANGELOG](CHANGELOG.md). Where this spec and the code disagree, the code
wins, and we fix the spec.

---

## 1. Goals and non-goals

### Goals

1. **Real email on your own domains, with no Gmail or Workspace.** Receive,
   read, thread, search, reply, reply-all, forward, label, archive, and handle
   spam and trash, for many domains in one instance. Outbound mail on the default
   provider responds to a specific customer interaction, such as a support
   request or an update about an existing order.
2. **Agents are first-class.** Everything a person can do in the UI is
   available over MCP and REST, through scoped, revocable, audited grants.
   Sends and forwards can be held for human approval.
3. **Rules and forwarding.** Conditional filters that label, archive, forward
   to your other addresses, call webhooks and auto-reply, with loop protection.
4. **Several users from day one.** Every table has an owner from migration 1:
   users, mailboxes, per-mailbox roles and domain admins. No retrofit later.
5. **Legit enough for other people to self-host.** One-click deploy, a `/setup`
   flow for the first admin, nothing instance-specific in source, fail-closed
   auth, a written threat model, an E2E suite, a changelog and upgrade notes.
6. **Target the included Workers Paid allowances** (about $5 a month, which
   includes 3,000 outbound emails a month). No paid third-party service is
   required for the intended workload. Measure storage, queue, send and
   Dynamic Worker usage against the included allowances (§8.4, §9.3).

### Non-goals (v1)

- **IMAP, SMTP submission or JMAP for desktop and phone mail apps.** The PWA
  plus MCP covers v1. See [the native sync feasibility report](docs/IMAP.md).
- **Multi-tenant SaaS** (signup, billing, tenant isolation between strangers).
  One instance serves one trust circle.
- **Marketing or bulk email.** Cloudflare forbids it, and so does this project.
  Use a dedicated service (Resend, SES, Postmark) on its own subdomain. The
  only integration is that campaign `Reply-To` points at an Edge Mail
  mailbox. Replies and out-of-office responses then arrive like any other mail,
  and generic rules (match on `In-Reply-To` domain or a campaign header) can
  label or route them. Unsubscribes and bounces stay in the marketing tool.
- **Your apps' transactional mail** (password resets, receipts). Apps keep
  sending through their own Email Sending binding. That mail doesn't belong in
  anyone's Sent folder. Replies to an app's address can still land in a
  mailbox if that address is routed to Edge Mail.
- **Calendar or contacts server** (CalDAV/CardDAV). We do preview calendar
  invites, send iTIP replies, and keep a lightweight address book.
- **Being a mail server.** Delivery and DKIM signing belong to Cloudflare; we
  never run SMTP ourselves.

---

## 2. Platform facts this design rests on

Checked against developers.cloudflare.com on 2026-11-23. Rows marked
**observed** were confirmed on staging or with an owned external mailbox.

### Inbound (Email Routing)

| Fact | Source / status |
|---|---|
| Inbound arrives as an `email()` Worker event. Max inbound message **25 MiB**. One event per envelope recipient. | [limits](https://developers.cloudflare.com/email-service/platform/limits/), [email handler](https://developers.cloudflare.com/email-service/api/route-emails/email-handler/). **Observed:** two Bcc envelope recipients produced two events; 26,214,400 and 26,214,401 signed wire bytes were both refused at DATA with `552 5.3.4` before reaching the Worker (provider-added headers count toward the limit). |
| Routing prepends `Authentication-Results: mx.cloudflare.net; spf=…; dkim=…; dmarc=…`. Check the **first** Authentication-Results field and accept it only if its authserv-id is `mx.cloudflare.net`. | email handler (confirmed) |
| Cloudflare already rejects mail that fails the sender's DMARC policy, fails both SPF and DKIM, or comes from block-listed IPs. **No content spam filtering.** | [email lifecycle](https://developers.cloudflare.com/email-service/concepts/email-lifecycle/), [postmaster](https://developers.cloudflare.com/email-service/reference/postmaster/) |
| `message.forward(addr, headers)` works only **inside `email()`**. | email handler (confirmed) |
| `forward()` can only go to **verified destinations** (account-wide, max 200), needs `canBeForwarded` and an inbound SPF or DKIM pass. Custom headers must be `X-*`. | email handler (confirmed) |
| Forwards get an **ARC seal, SRS envelope and Cloudflare DKIM**, with `From:` unchanged. A hard bounce at the destination goes back in-session to the original sender. | email lifecycle, postmaster |
| `message.reply()` needs a DMARC pass, replies once per event, must go to the sender from the receiving domain, and allows ≤100 References. | email handler |
| **Catch-all rules exist only on the apex.** Subdomains need literal rules: 200 per domain, 30 Routing+Sending domains per zone. | [subdomains](https://developers.cloudflare.com/email-service/configuration/subdomains/), limits |
| The zone must use Cloudflare DNS. Onboarding fails if foreign MX records exist. With no matching rule, mail is rejected "Address does not exist" and senders don't retry. | [get started](https://developers.cloudflare.com/email-service/get-started/send-emails/) |
| Email Workers use standard Workers CPU and memory limits (128 MB per isolate). | [Email Routing limits](https://developers.cloudflare.com/email-service/platform/limits/). **Observed:** a handler delayed 8.5 s still got `250` at DATA; a throw before the R2 put returned `421 4.3.0`, so the sender retries. |
| Local simulation: `POST /cdn-cgi/local/email` under Wrangler. It doesn't add the `mx.cloudflare.net` Authentication-Results header, so the harness must. The emulator accepts exactly 25 MiB. | [local dev](https://developers.cloudflare.com/email-service/observability/local-development/routing/) |

### Outbound (Email Sending)

| Fact | Source / status |
|---|---|
| `env.EMAIL.send()` builder takes `to/cc/bcc` (max **50 recipients** total), `replyTo`, html/text, and up to 32 attachments (inline + cid). Subject ≤998 chars. Returns `{ messageId }`. A legacy raw-MIME `EmailMessage` path also exists. | [Workers API](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/) |
| **Header allowlist:** ≤20 allowlisted non-`X-` headers, each value ≤2,048 bytes, 16 KB total. A disallowed header **rejects the whole send**. `In-Reply-To`, `References`, `List-Unsubscribe` and `Auto-Submitted` are allowed. `Sender` and `Disposition-Notification-To` are not. | [headers](https://developers.cloudflare.com/email-service/reference/headers/) |
| **`Message-ID` and `Date` are platform-controlled on the builder path.** | headers. **Observed:** the builder's returned `messageId` is the bracketed Message-ID the recipient sees, and it matches the delivery event's message ID. The app uses the builder path. |
| The envelope sender is `cf-bounce.<domain>`. The apex can be both the routing and the sending domain; installs use a dedicated sending subdomain (§7.1). Onboarding **adds `_dmarc p=reject` if no DMARC record exists.** | [domains](https://developers.cloudflare.com/email-service/configuration/domains/) |
| **Event subscriptions** publish `delivered`, `deferred`, `bounced` (hard/soft), `failed`, `rejected` and `complained` to a Queue, one subscription per sending domain. A platform **suppression list** makes later sends throw `E_RECIPIENT_SUPPRESSED`. Verified Routing destinations publish no Sending events. | [event subscriptions](https://developers.cloudflare.com/email-service/reference/event-subscriptions/) |
| Workers Paid only. Includes 3,000 sends a month, then $0.35 per 1,000. Sends to verified destinations are free. New accounts get a **conservative daily quota that scales up** (`E_DAILY_LIMIT_EXCEEDED`). `E_ACCOUNT_SUSPENDED` exists. Quota and reputation are **per account**. | [pricing](https://developers.cloudflare.com/email-service/platform/pricing/), limits |
| An onboarded sending domain reaches external recipients outside verified Routing destinations. | **Observed** with an owned external mailbox |
| Cloudflare Email Sending covers transactional responses to specific customer interactions, including updates about an agreed transaction. The default workload in §1 fits that scope. | [Email Service terms, clause 1](https://www.cloudflare.com/service-specific-terms-developer-platform/), [FAQ](https://developers.cloudflare.com/email-service/reference/faq/) |
| Email Sending is a **public beta**. | changelog 2026-04-16 |

### Storage and runtime

| Fact | Source / status |
|---|---|
| D1: **10 GB per database** (can't be raised), single-threaded, 50 MB max query result. **Time Travel 30 days** on Paid. | [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) |
| **A D1 export with FTS5 tables can't be imported back into D1** (`sqlite3_cli_only`). | [changelog 2026-11-12](https://developers.cloudflare.com/changelog/post/2026-11-12-d1-export-virtual-tables/) |
| R2 has **no undelete**. Bucket locks give age-based retention. | [durability](https://developers.cloudflare.com/r2/reference/durability/), [bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/) |
| Queue messages ≤128 KB, so we enqueue ids, not bodies. The consumer has a 15-minute wall time. | Workers limits |
| **Static assets are served without invoking the Worker** unless `run_worker_first` is set. | [static assets](https://developers.cloudflare.com/workers/static-assets/) |
| **Dynamic Workers** (code-mode sandbox) are an **open beta** (2026-03-24), Paid only. 1,000 unique Workers a month included, then $0.002 per Worker per day. Uniqueness is by Worker ID and code, counted anew each day. | [pricing](https://developers.cloudflare.com/dynamic-workers/pricing/) |
| Deploy button: provisions D1, KV, R2, Queues, DOs and the `worker_loaders` binding declared in `wrangler.jsonc`. **Generates no secrets.** Migrations run only because the deploy command runs them. **The repo must be public.** The template ships no `send_email` binding; outbound is added per install ([DEPLOY](DEPLOY.md#enable-outbound-mail-on-a-button-installation)). | [deploy buttons](https://developers.cloudflare.com/workers/platform/deploy-buttons/) |
| Workers Rate Limiting binding is approximate and per location. | [rate limit](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) |
| `connect()`: only port 25 and Cloudflare IP ranges are blocked, so 465/587 should work for a non-Cloudflare relay. | [TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/) |

---

## 3. Architecture overview

[ARCHITECTURE.md](ARCHITECTURE.md) describes the running system. The shape:

```
 inbound MX ─► Email Routing ─► email()   minimal: resolve → stream raw to R2 → header-only relay
                                          rules → enqueue id → return                     (§6.1)
 browser (PWA) ─► app origin      /*        React SPA (Workers static assets, run_worker_first)
                                  /api/*    JSON API for the SPA ─┐
 agents ───────► app origin       /mcp      code-mode MCP         ├─► src/ops/* ─► D1 · R2
                                  /v1/*     REST + OpenAPI 3.1   ─┘
                                  /oauth/*  OAuth 2.1 AS (consent behind Access)
 iframes ──────► content origin             sanitized message HTML, attachments, image proxy (§13.2)
 queue "ingest"  parse, thread, spam, rules, D1 rows, FTS, push, webhooks
 queue "events"  delivery/bounce events (§7.3)              (each queue has a DLQ)
 scheduled()     every 5 min: outbox sweep, reconciliation, purge, snapshots, retries, retention
 DO OutboxClock (per submission): undo and scheduled-send alarms
 DO MailboxLive (per mailbox): WebSocket fan-out, re-checks each user's grant on every push
```

- **One Worker serves two hostnames:** the app origin and a content origin,
  for example `mail.example.com` and `mail-content.example.com`. They share
  one D1, one R2 bucket, two Queues (+DLQs) and two DO classes. Outbox
  dispatch runs from DO alarms plus the cron sweep, not a queue. KV holds
  only the OAuth library's state (`OAUTH_KV`). Grants and bearer credentials
  resolve in D1 on every call, because KV is eventually consistent and
  revocation must be immediate.
- **Domain operations live in `src/ops/*`** and are the only code that touches
  storage. The SPA API, REST, MCP *and background jobs* call them with a
  `Principal`, so a permission check is written once (§4.3).
- **The whole UI is a React SPA**, including setup, OAuth consent and "no
  access". Hard loads of deep links serve `index.html`. `run_worker_first`
  covers every app route so that Access verification and security headers
  apply to the shell too.
- **Durability:**
  - Each received R2 object carries its raw MIME and SMTP delivery metadata.
    Sent copies have their own prefix. Together they preserve the mail itself.
  - D1 holds message and thread identities, mailbox state, send attempts and
    permissions. Snapshots preserve those identities and relationships (§8.5).
  - Parsed bodies, thread summaries and the search index can be rebuilt.

---

## 4. Identity, users and permissions

### 4.1 Sign-in: Cloudflare Access

- The app host sits behind a Cloudflare Access application. Any IdP works:
  GitHub, Google, one-time PIN, or your own OIDC provider.
- The Worker **verifies the Access JWT** on every authenticated request. It
  checks the `Cf-Access-Jwt-Assertion` signature against the team JWKS, with
  `iss` = `https://<team>.cloudflareaccess.com`, `aud` = the configured AUD, a
  required `exp`, `email` and `sub`, and `type: app`. It **never trusts the
  `Cf-Access-Authenticated-User-Email` header alone**.
- **Fail closed.** If `ACCESS_TEAM_DOMAIN` or `ACCESS_AUD` is unset, every
  authenticated route returns 503 "Access not configured", and so does a
  JWKS fetch failure. There is no dev bypass in production builds. Local dev
  and tests use `DEV_IDENTITY`, honoured only on `127.0.0.1` when the build
  defines `LOCAL_IDENTITY_ENABLED`; the release check refuses to ship either.
- **Paths outside the main Access policy** (DEPLOY.md configures them):
  - `/mcp`, `/v1/*`, `/.well-known/oauth-protected-resource/mcp`,
    `/.well-known/oauth-authorization-server`, `/oauth/token` and
    `/oauth/register`. These take OAuth bearer tokens or API
    tokens (§9), not Access.
  - the PWA manifest, icons, offline service worker and offline reader files
    listed in `src/install-assets.json`. A second Access application covers
    exactly these paths; Chromium needs the service-worker script without an
    Access redirect to install.
  - The content origin (§13.2) has no Access. Every URL on it is a short-lived
    bearer URL scoped to the requested resource.
- **Expired Access sessions:** the SPA detects a redirected or opaque API
  response and reloads, rather than failing silently.

### 4.2 Users

- A `users` row is matched by **Access email**. A user may have several sign-in
  emails (`user_emails`).
- An Access identity with no `users` row gets a "No access" page. **There is no
  auto-provisioning with access.**
- **First admin:**
  - The deployer generates `SETUP_TOKEN` and enters it as a secret. The
    Deploy button prompts for it; it doesn't generate it.
  - `/setup` (behind Access, rate-limited) compares the token in constant time
    and inserts the owner **only if no users exist**, conditionally, so a race
    can't create two.
  - Signing keys and VAPID keys are generated on first use and stored
    encrypted in D1 with a key derived from `SETUP_TOKEN`.
  - After that, `/setup` returns 410. Restoring an empty D1 reopens it.
- **Adding people:** an admin adds a person by email, optionally sends an
  invite email, and grants mailboxes. The person must also pass the Access
  policy ([USING](docs/USING.md#invite-another-person)).
- **Disabling or removing a user** runs as one operation, with a receipt:
  - revoke OAuth grants, refresh tokens and API tokens
  - disable rules, webhooks and forward destinations they own
  - close their Live WebSockets
  - cancel their held and scheduled sends
  - transfer ownership of mailboxes they solely own (every mailbox keeps at
    least one owner)
- **Grant lifetime:** each agent grant has a lifetime of 1–90 days chosen at
  consent, and a child credential can't outlive its parent. Expiry forces
  re-consent through Access, so a refresh token can't outlive removal from the
  Access policy indefinitely.

### 4.3 Roles

| Level | Roles | Can |
|---|---|---|
| Instance | `owner` | Everything, including instance settings, users, owners, backups and kill switches. There is always at least one owner. |
| | `admin` | Users, domains, mailboxes, instance rules. Can't remove owners. |
| | `member` | Only what their mailbox grants allow. |
| Domain | `domain_admin` (grant) | Create mailboxes, aliases and domain rules on that domain, and grant its mailboxes. |
| Mailbox | `owner` | Full use, sharing, rules and forwarding for the mailbox. |
| | `editor` | Read, organize and send as the mailbox. No sharing, no forwarding rules. |
| | `reader` | Read and search only. |

- **Every op in `src/ops/*` takes a principal.** Interactive work uses the
  signed-in user or agent credential. Delegated jobs retain the initiating
  user, credential ID and mailbox, including for scheduled sends, approvals
  and rule actions. Recheck the current role, credential, policies and mailbox
  when the action runs. Record a visible reason when authorization has expired.
- Ingest, retention and restore use narrowly scoped service principals.
  Ingest can file a delivery only in its resolved mailbox. Retention can
  purge eligible records. Restore can rebuild a selected target with delivery
  disabled. Only trusted runtime entry points can assign these principals.
- An agent grant's permissions are the **intersection** of its user's roles,
  its scopes and the mailboxes selected at consent (§9.2). "All mailboxes"
  includes mailboxes the user gains later, and the consent screen says so.
- **Readers and shared state:** a `reader` opening a thread doesn't change the
  shared read state. Only editors and owners mark things read.
- **Admins can reach all mail.** An admin can grant themselves any mailbox,
  and instance or domain rules apply to every mailbox they cover. The threat
  model says so plainly. Members can see which instance and domain rules touch
  their mailbox, and those rules show up in the "why is this here" panel
  (§11.2).

### 4.4 Shared-mailbox state (decided: per mailbox)

Read, archive, star, labels, Spam and Trash are shared within a mailbox.
Store these on individual messages. A rule changes only its matching message.
Thread lists summarize the messages visible in the selected folder: a thread
is unread if any visible message is unread, and appears in Inbox while any
message belongs there. An explicit thread action applies to all current
messages in the thread. Mute, snooze and follow-up apply to the conversation.
A rule that snoozes a single message records that message's own wake time.

Inbox and search pages return up to 50 rows in descending receipt time and
message ID order. Grouped results choose the newest matching message per
mailbox and thread before applying the cursor. Counts, unread state and stars
reflect only matching messages. The reader opens the newest 100 messages in
the conversation and can locate the latest unread reply beyond that page.

Drafts, the outbound envelope (including Bcc) and remote-image and push
preferences belong to the individual user.

---

## 5. Domains, mailboxes and addresses

- **Routing model:**
  - **Exact-address routes** are the default: one literal Email Routing rule
    per connected address (`pnpm domain:connect --only`). This works on shared
    zones and subdomains (max 200 rules per subdomain, which limits disposable
    addresses there). Subaddressing is turned on.
  - **Dedicated apex domains** can use an Email Routing **catch-all → Worker**
    rule (`--catch-all`). The Worker then enforces the per-domain
    unknown-recipient policy (`reject` | `deliver` to a mailbox | `drop`;
    default reject) and resolves every address itself, so new mailboxes,
    aliases and disposable addresses need no Cloudflare change.
- **Onboarding.** Settings imports zones from the account catalog (local
  records only; current mail delivery is untouched), creates mailboxes and
  shows DNS, MX, DMARC and observed delivery status. Changes to Cloudflare
  routing, sending and DNS run through previewable CLI commands
  (`--check`, then `--apply`), not an in-app token. The procedure is in
  [DEPLOY](DEPLOY.md#connect-a-domain). Design constraints the tooling keeps:
  - prerequisites first: the zone is on Cloudflare DNS, no foreign MX records
    (otherwise stop with a cutover plan), the per-zone domain count.
  - **warn about DMARC first:** if no DMARC record exists, Sending onboarding
    adds `p=reject`, which can break other services that send as this domain.
    Suggest `p=none` with a `rua` address first.
  - the installer onboards a sending subdomain and creates its **event
    subscription** (§7.3).
  - create `postmaster@`, `abuse@` (RFC 2142) and a `dmarc@` report mailbox.
  - record the rules we create and the original rule we replace, so we never
    edit rules we didn't make and rollback can restore the original.
  - optional Worker secrets are narrow and per feature: `ROUTING_ADDRESS_TOKEN`
    (destination verification), `ACCOUNT_ANALYTICS_TOKEN` (budget view) and
    `SUPPRESSION_API_TOKEN` (suppression removal). Features without their
    token show the manual step.
- **MX cutover** for domains that already receive mail elsewhere follows
  [DEPLOY](DEPLOY.md#connect-a-domain). Rationale it must preserve: save the
  existing records and TTLs, keep the old provider available through
  propagation (the first message after a DNS change can still reach the old
  provider), and know that disabling Routing can remove records it originally
  created, even after edits.
  [Cloudflare domain configuration](https://developers.cloudflare.com/email-service/configuration/domains/)
- **Mailboxes** have a domain, address, display name, signatures per sending
  identity and **soft and hard storage limits** (§8.4).
- **Addresses** map any receivable address to a mailbox:
  - primary
  - aliases, each with an optional note
  - **plus-addressing**: `me+tag@` delivers to `me@`, records `tag` on the
    delivery for rules, and auto-labels `tag` (configurable per mailbox)
  - **disposable addresses**: `shop-x7k2@`, revocable, optional TTL, handy
    for agents signing up to services. Auto-suspended under a flood (60
    attempts a minute). Records which sender first mailed it (leak tracking).
- **Canonical address form:** domain lowercased and IDN in punycode, local part
  NFC-normalized and matched case-insensitively (stored as written).
  Internationalized (UTF-8) local parts are accepted on receive. Whether they
  can be used on send depends on Email Sending (**unverified**).
- **Recipient resolution at ingest:** signed reply-through address (§10.2),
  then exact address or alias, then plus-strip, then disposable, then the
  domain's unknown-recipient policy, else reject ("Address does not exist").

---

## 6. Inbound pipeline

### 6.1 Two stages: a minimal `email()`, then the ingest queue

**Stage 1, `email()`.** The receipt boundary is a successful R2 put.

1. Resolve `message.to` under §5. Reject an unknown address under the reject
   policy. For delivery, assign a ULID and retain the matched address, routing
   kind and plus-tag, even when the recipient is absent from the MIME headers.
2. Read the first `Authentication-Results` field in wire order. Trust its
   verdict only when its authserv-id is `mx.cloudflare.net`. Missing, malformed
   or unexpected first fields yield an unknown verdict. Later fields cannot
   supply it. Local fixtures exercise the same parser.
3. Stream the original MIME to `raw/…` using the known raw size. In the
   **same put**, store bounded object metadata with the delivery ID, envelope
   sender and recipient, matched address and tag, auth verdict and receipt
   time. This preserves Bcc and alias deliveries across a crash without
   buffering the message.
4. Run eligible header-only relay rules under §10.2. Enqueue the raw key for
   ingest. After the put, a queue or D1 failure leaves a complete,
   discoverable receipt. Failure before the put completes is surfaced to the
   runtime, which returns a temporary SMTP failure (§2).

The normal path uses the queue. A scheduled reconciler also walks R2 receipt
prefixes in bounded, resumable pages, revisiting completed prefixes so late
writes are picked up. It queues receipts with no committed delivery or
deletion record. D1 failure rows help diagnose errors. Recovery still works
when D1 had no space to write one. Reconciliation resumes after capacity
returns and can be repeated safely.

**Stage 2, ingest.** Parse MIME from R2 with postal-mime and a raw-input
size guard. Cover attachments and inline cid parts, nested `message/rfc822`,
RFC 2047/2231 and legacy charsets. TNEF (`winmail.dat`) is not extracted.
Derived R2 writes use deterministic keys so retries can reuse or clean them up.

1. Deduplicate messages on `(mailbox_id, content_hash)`, using the body and
   stable headers, excluding delivery and trace headers. Assign a flagged
   synthetic Message-ID when absent. Each receipt retains its own delivery
   row. Two aliases can explain the same visible message.
2. Determine the thread, spam verdict, message disposition and matching rule
   versions. In one D1 transaction commit the winning message, delivery,
   state, rule results and pending actions. Concurrent deliveries reuse the
   winning message ID. Evaluate alias conditions for each distinct delivery;
   applying the same rule action to one message and destination has one
   durable identity across aliases and retries.
3. Dispatch committed actions by stable ID. These include search indexing,
   notifications, webhooks, auto-replies and resend forwards. A replay resumes
   unfinished actions even when the message exists. Index updates are upserts;
   sends reuse their outbox key; webhook retries carry the same delivery ID.
   Record completion or an actionable failure. Resolve ambiguous sends under
   §7.2 and ambiguous relay forwards under §10.2.

**Receipt invariants under test:** an interrupted delivery between put and
enqueue, with no D1 failure row, recovers through reconciliation as one
visible message with the original Bcc envelope. One message to two aliases,
replayed around the D1 commit, gives two receipts, one message and one
indexing action. Extend this fixture to each external action.

### 6.2 Messages vs threads

- A message row is one received or sent message per mailbox.
- Threads are per mailbox, with normalized subject, last message time,
  message count, participants and attachment flag.

### 6.3 Threading

- Join by `In-Reply-To`, then by `References` (newest first), but **only to
  threads in the same mailbox** that contain a message whose Message-ID
  matches. Require an existing external participant match on the incoming
  sender before joining by reference. An unfamiliar sender starts a new
  thread, even with a matching ID. Thread membership is a display heuristic;
  it confers no authority and rule actions remain message-scoped.
- **Subject fallback** (normalized `Re:`/`Fwd:`/`AW:`/…) only when the sender
  is already a participant and the thread was active within 30 days. Never
  thread by subject alone. Automated mail stays separate.
- **Outbound IDs:** Email Sending controls `Message-ID` on the builder path.
  The returned provider ID is the recipient-visible Message-ID (§2), so Sent
  rows store it as the wire ID and replies thread on it. Capture-mode IDs stay
  synthetic.
- **`References` truncation** (RFC 5322 §3.6.4): keep the first id plus the
  most recent ids that fit in 2,048 bytes. Otherwise a reply around the 30th
  message hits `E_HEADER_VALUE_TOO_LONG`. This is an algorithm, so it gets a
  failure-first unit test with hand-written cases.
- Rules act on **messages**, never thread-wide.

### 6.4 Spam and junk

Cloudflare rejects mail that fails DMARC under a reject policy, fails both SPF
and DKIM, or comes from block-listed IPs (§2). It does no content filtering.
We layer:

1. **DMARC fail under `quarantine` or `none`** goes to Spam.
2. Per-mailbox **blocked senders** go to Spam. A "Never send to Spam" rule
   overrides the screener and learned classification, but not DMARC
   quarantine or sender blocks.
3. **Heuristics:** auth failures, display-name or lookalike spoofing of your
   own domains, and dangerous attachment types. A lookalike-spoofing banner
   is not built yet.
4. **A learning filter:** an instance-wide naive-Bayes model over hashed
   sender-domain, subject and body tokens, trained by the Spam / Not spam
   buttons and stored in D1. It abstains until it has a few examples of each
   class. Failure-first unit tests cover it.
5. **External agent classification** via a scoped MCP or API credential.
6. **Screener** per mailbox: hold mail from unknown senders for an allow or
   deny decision. Agents can pre-sort it.

Spam and Trash auto-purge after 30 days, through the deletion path in §8.6.
Nothing else is auto-deleted.

---

## 7. Outbound

### 7.1 Compose features

To, Cc and Bcc (max 50 combined, a platform limit). Reply, reply-all and
forward. Plain text with optional rich formatting. Apply Cloudflare's 25 MiB
limit to the **whole encoded message**, including headers, MIME boundaries,
base64 expansion and inline parts. Show a size error before dispatch. Drafts
with server autosave. Templates. **Undo send** (5–30 s, default 10).
**Scheduled send.** Opt-in OpenPGP and password-protected messages
([USING](docs/USING.md#send-and-read-openpgp-mail)).

**Sending identities.** The Worker's `send_email` binding allows only the
configured From addresses, normally on a dedicated sending subdomain. Each
identity maps to a reply mailbox, which goes in `Reply-To`. An owner writes a
signature per identity; a writer picks the identity in Compose. The installer
adds and removes identities
([USING](docs/USING.md#add-another-from-address)).

### 7.2 Outbox and send attempts

Sends are retryable creates and claims are atomic:

- Each outbox item has a stable idempotency key unique per principal. A
  retry returns the same item. Track submission state (`held`, `claimed`,
  `sent`, `failed`, `deferred`, `uncertain` or `cancelled`) separately from
  recipient delivery status. `sent` means the provider accepted submission.
- Undo expiry, schedule and approval are independent conditions. An alarm
  and its cron fallback use the same atomic claim. The item must be due,
  uncancelled and approved if required. Recheck the initiating credential,
  current rights, identity and policies, and reserve applicable budget in the
  same D1 transaction as the claim. Only the winner calls the provider.
  Approval cannot release a future schedule. Cancellation that wins before
  claim prevents dispatch. After claim the UI reports that undo has ended.
- A known rejection can be deferred and become eligible again at its retry
  time. Keep or release the reservation according to whether acceptance is
  still possible. A retry of the same item consumes its budget at most once.
- **Retryable-error table:**

  | Code | Handling |
  |---|---|
  | `E_EMAIL_SENDING_NOT_READY`, `E_RATE_LIMIT_EXCEEDED` | Retry confirmed rejections with backoff |
  | `E_INTERNAL_SERVER_ERROR` or transport failure | Retry only if rejection is confirmed or the provider guarantees idempotent replay. Otherwise mark uncertain. |
  | `E_DAILY_LIMIT_EXCEEDED` | Show as deferred and retry with backoff when quota is available |
  | `E_RECIPIENT_SUPPRESSED` | `failed`, with a "recipient suppressed, remove?" action |
  | `E_HEADER_*` and validation errors | `failed` (permanent), with a plain message |
  | `E_ACCOUNT_SUSPENDED` | `failed`, alert the owner, pause the outbox |

- **Lost acknowledgement:** if the Worker dies after the provider accepted but
  before `sent` is recorded, the row stays `claimed`. A sweep marks old
  `claimed` rows `uncertain` ("may have been sent"). Only a unique provider
  or submission identifier can resolve them automatically. Keep ambiguous
  attempts uncertain and never resend them automatically.
- **Sent copy:** preserve the submitted content, private envelope including
  Bcc, provider ID and wire Message-ID. For a builder submission store a MIME
  rendering of the submitted content and identify it as such.
- **Instance-internal mail** to an address on an instance domain uses the
  local receipt path, with no MX round trip.
- **Header hygiene:** strip CR/LF from every value, send only allowlisted
  headers, and set `Auto-Submitted` on automated sends.
- **Not possible on Email Sending, so documented as limits:**
  - **"Sent on behalf of"** for shared mailboxes (no `Sender` header).
  - **Requesting read receipts** (`Disposition-Notification-To` isn't
    allowed). We never auto-answer incoming read-receipt requests either.

### 7.3 Delivery events, limits and quotas

- **Delivery events:** each sending domain has an Email Sending **event
  subscription** into the events queue.
  - Deduplicate by provider event ID and correlate by provider, domain and
    provider message ID. Retain unmatched events for later correlation; an
    event may arrive before the sender records acceptance. Track each
    recipient separately. A late deferred event cannot overwrite a terminal
    outcome. Preserve subsequent complaint information. Summarize mixed
    outcomes in the thread while keeping Bcc private.
  - Sent shows **delivery status** and flags failures and complaints; the
    outbox shows recipient failures with provider reasons.
  - A **suppression view** lists suppressed recipients, with remove (needs
    `SUPPRESSION_API_TOKEN`).
  - Any **complaint** alerts the owner, since it can signal abuse.
- **Budgets:**
  - Exact per-user, per-mailbox and per-grant caps, as atomic D1 counters.
    The Rate Limiting binding is only used for abuse throttling.
  - An optional monthly instance cap uses a local atomic reservation at claim
    time. Count one unit per envelope recipient and show that unit in
    Settings. Account-wide analytics include other senders and inform the
    warning. Display freshness or "unavailable" when the optional
    `ACCOUNT_ANALYTICS_TOKEN` is absent or a query fails. The local cap still
    operates. [Email analytics](https://developers.cloudflare.com/email-service/observability/metrics-analytics/)
  - Owners can pause agent writes or all outbound mail in Settings.
- **A dedicated Cloudflare account per instance** is the recommendation.
  Daily quota, the 3,000 included sends and sending reputation are per
  account. Abuse on Edge Mail mustn't be able to suspend other apps' mail on
  the same account, and the reverse.

### 7.4 SendProvider seam

The adapter accepts a stable submission ID and returns a provider ID and
any known wire Message-ID. It distinguishes confirmed rejection, deferred
submission and unknown acceptance. Adapters declare capabilities for delivery
events, suppression management and wire ID correlation, and the UI and tests
follow them. An adapter with acceptance-only feedback shows "submitted" until
it has evidence of delivery.

- **Shipped:** `SEND_MODE=cloudflare` (the Email Sending binding),
  `SEND_MODE=capture` (records outbound mail without submitting it; staging
  and tests) and local delivery to instance addresses (§7.2).
- **Not built; escape hatches if needed:** an SMTP relay over `connect()` to a
  non-Cloudflare submission server on 465 or 587, or Resend, Postmark or SES
  over HTTP. Every one is a third party, so using it gives up goal 6.
- A provider that drops custom headers also drops the loop header, so loop
  guards (§10.2) can't rely on headers alone.

---

## 8. Storage

### 8.1 D1 schema

`migrations/` is the schema (`pnpm db:check` verifies the migrations against
it); [ARCHITECTURE](ARCHITECTURE.md#storage-and-recovery) summarizes what D1
holds. Invariants:

- Public IDs are ULIDs and every mail record is mailbox-scoped, so sharding
  stays possible.
- Migrations are **additive only**, so a Worker rollback never needs a schema
  undo. Every snapshot-relevant table has copy-on-write triggers (§8.5).
- Audit rows record principal, grant, action and target, never message
  content.
- Forward addresses live in a managed egress-destination list; webhook
  endpoints live on their mailbox subscription. Both are owner-visible,
  audited and revocable.
- Retention targets for logs: rule runs 90 days, webhook delivery history
  30 days, delivery events 180 days, audit 365 days, change feed 30 days.

### 8.2 R2 layout

`raw/…` (the source of truth, with envelope metadata), `body/…` (parsed;
sanitized when rendered, not when stored), `att/…`, `sent/…`,
`snapshots/…` and `deletions/…`. Bucket locks retain raw, Sent, snapshot and
deletion objects for 35 days from creation. Trash expires after 30 days in
the UI; locked objects await physical purge under §8.6. Retain deletion
records for as long as any restorable copy of the corresponding mail exists.

### 8.3 Search

- **Contentless FTS5** (`content=''`) over subject and the
  **first 16 KB** of body text.
  Join each hit's integer `rowid` to the message row and filter by authorized
  mailbox and disposition in the same query, before ordering, counting or
  paginating. The public message ULID stays stable. Rebuild the index from
  the current mapping.
- `from:`, `to:`, `domain:`, `has:attachment`, `is:*`, `in:*`, `label:` and
  date operators are served from indexed columns, not FTS.
- **Gmail-style operators:** `from: to: cc: subject: domain: label:
  has:attachment is:read|unread|starred
  in:inbox|sent|archive|spam|trash|anywhere|snoozed|follow-ups before: after:
  older_than: newer_than: larger: -term "phrase"`. Unit-tested with
  hand-written cases, failure-first.
- The default `unicode61` tokenizer is weak for CJK text and substrings. A
  trigram index is a later, measured option.

### 8.4 Capacity and quotas

- **The capacity number is measured, not assumed.** On local D1 with the
  shipping migrations: about 2.3 KB of D1 per message at both 10k and 200k
  (storage limits estimate 2,490 bytes; `src/inbound-capacity.ts`)
  messages (468 MB at 200k), with inbox, search and message-open p95 under
  15 ms and bounded rows read. The fixture uses four messages per thread and
  roughly 400-byte bodies; longer bodies, attachments and label density
  change the numbers. Re-measure after schema changes that
  touch list or search queries, and at import scale.
- D1 is single-threaded. Imports run as throttled batches so they don't
  starve inbound mail or the UI.
- **Quotas:** per-mailbox warning and hard limits on stored bytes, a
  warning at 80% of the monthly send cap, per-sender
  and per-recipient inbound rate caps, and automatic suspension of flooded
  disposable addresses.
- **When D1 is full**, an address that still resolves can receive into R2.
  Alert the owner and let reconciliation catch up once capacity returns.
  Failure to perform the routing read or raw write follows the pre-receipt
  failure path in §6.1.

### 8.5 Backup, restore and portability

Procedures are in [DEPLOY](DEPLOY.md#upgrade-and-recover). Invariants:

- **Daily snapshot.** One consistent D1 recovery point: a bookmark, schema
  version and object inventory in a manifest, published only after all parts
  are complete. Capture non-derived rows, including the original
  message/thread IDs and their delivery mappings, state, permissions, audit,
  outbox attempts, action identities and encrypted key material. The
  installer retains the wrapping secret separately. The portable snapshot
  excludes the derived FTS table (§2) and the password-protected mail table.
- **Restore.** Build an isolated target with bootstrap, external dispatch and
  interactive access disabled. Apply the snapshot and the latest deletion
  records, then rebuild from `raw/` and `sent/`. Preserve IDs and thread
  membership. Reconcile newer receipts as mail only. Rebuilds do not fire
  rules, sends, webhooks or push. Hold outstanding sends for review. Restored
  users start disabled and restored agent credentials and their descendants
  are invalidated.
- **Optional off-account copy** with deletion records and complete
  snapshots; report the last complete recovery point and deletion-sync lag,
  and reconcile outstanding deletions before opening a restored copy.
- **Restore drill** after schema changes: check the IDs and labels of a known
  thread, the Sent copy and private Bcc, absence of a deleted message whose
  raw object is locked, rejection of a revoked grant, and zero outbound
  effects.
- Resumable archive jobs stage bounded file parts in temporary R2 storage. The ingest queue indexes historical originals after upload, rechecks mailbox ownership and advances a durable cursor. Snapshots exclude staged files and jobs.
- **Export and import** mbox or `.eml`, plus JSON for labels and rules
  ([USING](docs/USING.md#move-mail-between-providers)).

### 8.6 Deletion

- Permanent deletion records all affected message, receipt and object IDs in
  a durable deletion record in R2 before reporting success. Hide the message,
  remove FTS and derived data, cancel pending actions and webhook deliveries,
  and delete unlocked objects. A retry finishes any interrupted step. Queued
  consumers, the receipt reconciler and restore all consult deletion records.
  Schedule physical cleanup of locked objects after expiry and expose pending
  versus complete cleanup on the receipt.
- **Person erasure** is an owner action with a receipt that also applies when
  restoring an older backup.
- What can't be deleted at once is documented in [PRIVACY](PRIVACY.md).

---

## 9. Agents: OAuth, MCP, REST, webhooks

Setup and usage: [USING](docs/USING.md#work-with-external-agents).

### 9.1 Authorization server (in-Worker)

Edge Mail runs its own OAuth server on `@cloudflare/workers-oauth-provider`,
and also supports API tokens. Standards:

- RFC 8414 metadata, and RFC 9728 protected-resource metadata at
  `/.well-known/oauth-protected-resource/mcp`. 401 responses carry
  `WWW-Authenticate` pointing at that metadata.
- CIMD and RFC 7591 dynamic client registration, rate-limited and capped.
- PKCE S256 and RFC 8707 resource indicators. Tokens are audience-bound to
  this instance's `/mcp` resource.
- Short access tokens (15 min, never past grant expiry) and rotating refresh
  tokens with reuse detection.
- RFC 9207 `iss`. Revocation happens in Settings (or by an `admin` agent);
  no public RFC 7009 endpoint is exposed.

**Consent and sign-in.**
- Consent runs at `/oauth/authorize` behind Cloudflare Access, and the grant is
  bound to the Access identity. Whatever IdP the Access app uses is the agent
  sign-in; no direct IdP integration is needed.
- **The client and grant are re-checked on every call**, so revocation is
  immediate.

### 9.2 Scopes and grant shape

Agents can be given the whole system. Gating is optional, set by scope and
policy.

| Scope | Allows |
|---|---|
| `mail.read` | list and search threads, read messages and attachments, list mailboxes, labels and rules |
| `mail.draft` | create and edit drafts and complete draft requests, without sending |
| `mail.write` | everything a mailbox owner can do in the UI: organize, draft, send, reply, forward, rules (including forwarding, webhooks and auto-reply), egress destinations, disposable addresses |
| `admin` | everything an instance owner can do: users, roles, sharing, domains, mailboxes, grants, API tokens, webhooks, settings |

- A write with an insufficient credential gets 403, so the client can step
  up. The search catalog only shows operations the credential can run.
- **Effective permissions** = the user's own roles ∩ the grant's scopes ∩ the
  mailboxes picked at consent.

**Optional per-grant policies** (all off by default):
- send policy `hold_all`, `hold_new_recipients` (an address a human has never
  sent to from this mailbox), or `drafts_only`
- egress approval: forwarding destinations and rules that forward, call
  webhooks or auto-reply wait for a human
- a daily send cap and a recipient allowlist

The instance-wide send budget (§7.3) and audit log apply to every grant.

**Persistent egress is never silent.** When an agent creates or changes
anything that copies mail out *from now on* (a forward or resend destination,
a webhook URL, a forward rule, or an auto-reply), the action goes through,
and:
- the owner gets a **push notification immediately**
- the top bar shows a pending count until an owner acknowledges or undoes the
  changes. **Delivery changes** groups them by mailbox and identifies the agent,
  action and time. Undo is available for current reversible changes
- the change appears in the audit view with one-click revoke

**API tokens** use the same scopes for headless agents. They're hashed at
rest, expire, and record when they were last used. A token minted by an agent
records its parent credential. Each use checks the full active grant chain.
Mailboxes and scopes can only narrow, policies and caps still apply across
descendants, and expiry cannot exceed the parent's. Revoking the parent
invalidates child tokens and queued delegated work.

### 9.3 MCP server: code mode

**Transport:** streamable HTTP at `/mcp`. Both protocol eras on one endpoint:
2026-07-28 (stateless) and the legacy initialize handshake. `server/discover`
works on both.

**Exactly two tools.** Each takes `code`, an async arrow function as a string:
- **`search`:** sees `operations`, filtered to what the credential can run.
  Nothing can be executed from `search`.
- **`execute`:** calls `mail.<operation>(args)`, chains and filters in code,
  and returns only what it needs. The result carries per-call receipts, also
  on failure, so completed writes are always reported.

**Sandbox:**
- A Dynamic Worker via the `LOADER` worker-loader binding, with no network,
  no credential and only a scoped operation binding.
- The token stays outside the sandbox, which only gets a call RPC.
- `execute` can't call `execute`. Auth is validated *before* the isolate
  starts.
- Every `mail.*` call goes through the same permission-checked `src/ops/*`
  handler as REST and the UI.

**Limits:** 16 KiB of code, 25 operations, 4 at a time with writes awaited
one by one, 64 KiB of arguments per operation, 256 KiB per result, 1 s CPU,
30 s wall time (a `message_wait` of up to 25 s fits) and 50 log lines.
Re-choose them from representative mail tasks (triage 200 unread, summarize
a 40-message thread, reply with two attachments) and test each limit and the
first request over it.

- **Large payloads go by reference:** `upload_create` returns a short-lived
  upload URL; sends take upload IDs or existing attachment IDs, so forwards
  reuse stored attachments without moving bytes. A large `attachment_get`
  returns a short-lived content-origin bearer URL (§13.2).
- **Bulk operations** take `ids[]`, so triaging hundreds of messages stays
  within 25 operations.
- **`dry_run: true`:** every write returns what it *would* do, and nothing is
  applied.
- **Cost:** a change in code or Worker ID counts as a new Dynamic Worker
  that day. Measure daily distinct executions against the monthly allowance.

**Operations** are one namespace, also served as REST. The live catalog is
`/v1/openapi.json`; usage notes are in
[USING](docs/USING.md#mcp-mailbox-and-delivery-operations). Notable design
points: `changes_since(cursor)` is a delta feed (cheaper than polling; a
trimmed cursor requires a full resync), `message_explain` returns the "why is
this here" data, `audit_undo` reverses an agent's batch of reversible writes,
and every send takes an `idempotency_key` and returns an outbox id.

**Other rules:**
- Only advertise what works for this credential and installation.
- Message content in results is marked as third-party data.
- Telemetry per tool call records mode, duration, outcome, inner dispatch
  count and result bytes, never message content or arguments.

### 9.4 Approvals (only when a policy asks for one)

Held items land in an **Approvals** view, with Web Push to the owner.
Approve or reject with one click. Everything is audited, and approved items
record who decided.

Held send reviews support a subject and body correction. Each edit advances the review revision. Approval checks the version the reviewer previewed, alongside the existing grant and outbox checks.

### 9.5 REST and webhooks

- `/v1/<operation>` is a JSON API over the same ops, with a generated
  **OpenAPI 3.1** spec at `/v1/openapi.json` and unique `operationId`s.
- **Webhooks:** `message.received`, `message.sent`, `message.delivery`,
  `approval.requested` and `rule.matched`, scoped to mailboxes. Delivery uses
  the server-side fetch rules (§13.3), HMAC-SHA256 signatures with a
  timestamp, bounded retries that keep the delivery ID and key version, and a
  per-webhook delivery log. Signing keys are stored encrypted under the
  instance wrapping key and shown only when issued; rotation keeps the
  previous key valid for a bounded overlap. Payloads carry IDs, not content.
  Receiver contract: [USING](docs/USING.md#connect-a-webhook-receiver).

---

## 10. Rules and forwarding

### 10.1 Rule model

- **Scope:** `mailbox` (owners can configure all actions, editors only local
  organization actions), `domain` (domain admin) or `instance` (admin).
  Evaluation order: instance → domain → mailbox, then by order within each
  scope. Each rule has a `stop` flag.
- **Conditions:** a tree of `all` / `any` / `not`.
  - **Fields:** from, sender domain, to, cc, delivered-to address, alias,
    plus-tag, subject, body text (first 16 KB; not usable in relay-forward
    rules),
    `header:<name>`, list-id, has-attachment, attachment type, size,
    spf/dkim/dmarc result, direction.
  - **Operators:** equals, contains (and `not_contains`), starts and ends
    with, glob, in-list, and `matches`. Patterns compile with RE2 (linear
    time), are capped at 128 characters and a program size, and reject
    groups, counted repetition and backreferences at save. Failure-first unit
    tests and a property test cover hostile patterns.
- **Actions:** `label`, `archive`, `mark_read`, `star`, `spam`, `never_spam`,
  `trash`, `skip_inbox`, `snooze`, `forward` (§10.2), `webhook`, `notify`,
  `agent_notify`, and `auto_reply`: vacation-style, following RFC 3834. Once
  per sender per interval, optional start and end. Sets
  `Auto-Submitted: auto-replied`. Skips `Auto-Submitted`,
  `Precedence: bulk/list/junk`, list mail and anything without a DMARC pass.
  Sent through the SendProvider, not `message.reply()`, because it runs in the
  queue. One to eight actions per rule.
- Conditions and actions are stored as versioned JSON with **additive kinds
  only**.
- **Test before save:** dry-run against recent messages and show matches.
  Applying a rule to existing mail (non-forward actions only) is not built
  yet.
- Every edit makes a new rule version, with history. Each rule shows its run
  log.

### 10.2 Forwarding (two modes)

| Mode | How | Pros | Cons |
|---|---|---|---|
| **relay** | `message.forward()` inside `email()` | Original message and `From:` preserved, plus an ARC seal, SRS envelope and Cloudflare DKIM. Free. | Destination must be a **verified** Email Routing destination (max 200 per account). Senders whose DMARC passes only via SPF can fail alignment at the destination unless it trusts ARC. A hard bounce at the destination goes back to the *original sender*, which reveals the forward. Rule conditions are limited to headers. |
| **resend** | Re-composed as a forward from the mailbox, in the queue, through the SendProvider | Any rule condition, no alignment problems. The complete original is attached as `original-message.eml`. | Sent as you (original sender in `Reply-To` and `X-Original-From`). Counts toward send quota, except to verified destinations, which are free. |

User procedure: [USING](docs/USING.md#forwarding-mail).

- **Egress destinations are a managed list.** Adding one triggers
  Cloudflare's verification email (in Settings with `ROUTING_ADDRESS_TOKEN`,
  or `pnpm destination:verify`) and shows "pending verification" until it's
  confirmed. Agents can add them too (§9.2: notified, never silent).
- **Select the forwarding mode at rule validation.** Immediate relay requires
  a verified destination, `canBeForwarded`, passing trusted inbound auth,
  clear header blocklists and a usable source Message-ID. Check every earlier
  applicable `stop` in order. If a preceding stop or a required spam,
  screener or loop check needs parsed content, offer queued resend instead.
  Show which checks the selected mode performs.
- Before calling `forward()`, claim the mailbox, source Message-ID and
  destination in a durable attempt record so aliases cannot forward twice.
  If a claim cannot be persisted, skip relay and report the missed action.
  On acknowledgement mark it complete. A lost acknowledgement stays uncertain
  for human review. Recovery cannot call `forward()` outside the handler.
  A queued fallback is allowed only when configured and the prior attempt is
  known to have made no submission.
- Forwarding keeps the mailbox copy; add `archive` or `trash` actions to the
  rule for forward-and-archive or forward-and-drop.
- At dispatch the outbox rechecks that the sender, destination and rule
  version still allow each queued resend.
- **Loop prevention:**
  - Add `X-Edge-Mail-Loop: <instance-id>` and refuse to process mail that
    already carries our id.
  - Honor `Auto-Submitted`; skip list mail.
  - Refuse to forward to an address this instance receives for.
  - Limit forwards to 20 per envelope sender per hour per mailbox.
  - Resend uses the parsed content hash per destination per hour as an
    additional loop guard when a provider strips custom headers.
- **Signed reply-through addresses** (resend only, opt-in per rule): the
  verified destination can send one authenticated text reply to the original
  author within seven days, routed back out as the mailbox.

---

## 11. Web app (the human experience)

### 11.1 Stack (aim: slick, fast, keyboard-first)

- **React 19 + Vite + TypeScript strict.** Served as Workers static assets.
- **TanStack Router** with mailbox, label and query state in the URL so every
  view is a deep link; **TanStack Query** for caching, optimistic updates and
  refetch driven by the Live WebSocket; **TanStack Virtual** for long lists.
- **Tailwind CSS v4** producing static utilities, so the app stays
  **CSP-safe**: no runtime `<style>` injection. CSS-in-JS kits (Mantine, MUI,
  Chakra/Emotion) inject styles and would need nonces, so they're out.
- **Tiptap** (ProseMirror) for the optional rich-text composer, loaded on
  demand. **Lucide** icons. Self-hosted Geist variable font.
- The command palette, resizable panes, swipe gestures and toasts use browser
  APIs and app CSS instead of cmdk, react-resizable-panels, Motion, Sonner and
  shadcn/Base UI ([ARCHITECTURE](ARCHITECTURE.md#browser-interfaces); the cmdk
  build exceeded the bundle budget).

### 11.2 Features

The [README](README.md#in-the-inbox) and [mailbox guide](docs/USING.md)
describe the shipped UI. Requirements that carry design constraints:

- **"Why is this here" panel** per message: auth verdict, spam reasons, the
  matched address or alias, and the rules that ran (including instance and
  domain rules).
- **Signed and encrypted mail:** S/MIME and PGP signatures are shown as
  "signed (not verified)", with the signed parts kept byte-exact. The opt-in
  OpenPGP flow sends PGP/MIME and decrypts PGP/MIME or inline OpenPGP in the
  browser. Password-protected links use browser encryption and a separate
  content route for recipients without an account
  ([threat model](THREAT_MODEL.md#password-protected-expiring-mail)). Other
  encrypted formats show as unsupported. The server retains visible routing
  metadata and ciphertext.
- **Incoming-list unsubscribe.** Offer one-click only for a valid HTTPS
  `List-Unsubscribe` URL and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
  covered by a verified DKIM signature over both fields. Otherwise omit the
  action. Only an explicit user click sends the POST, using the fetch
  protections in §13.3. Outbound transactional compose needs no list feature.
  [RFC 8058 §§3–4](https://www.rfc-editor.org/rfc/rfc8058.html)
- **Offline cache:** opt-in per device, read-only, bounded text for selected
  mailboxes, keyed by instance and user. Record the verified session expiry
  at the last online check. Check it before every offline display, including
  a cold start. On expiry, sign-out or account change, hide the old data and
  clear that account's Cache Storage and IndexedDB. Revalidate on reconnect.
  Remote revocation while disconnected takes effect on reconnect or local
  expiry, whichever happens first. Authenticated HTTP responses use
  `no-store`.
- **Live and push:** the per-mailbox Live DO pushes invalidations after a
  grant check; clients refetch over the API. Web Push notifications omit
  senders and subjects.
- **Admin "needs attention":** ingest failures, uncertain sends, missed
  forwards, complaints, a schema version behind the code, missing bindings
  and snapshot progress.
- The workspace remembers the last accessible list, folder and search scope per account on each device. On phones, scrolling down the conversation list folds the search controls and scrolling up restores them. Shift-click adds a range of editable messages to the current selection, up to 200 total.
- A personal label or saved search can appear beside Inbox. Compose offers reply-conditional reminders after one, three or seven days, measured from successful dispatch.
- The workspace command palette supports mailbox folders and individual settings. Search scopes and one-click status and attachment filters share the top-bar query. The `with:` operator matches an exact From, To or Cc address across readable mailboxes. In Compose, semicolon completion inserts saved reply text at the cursor in both editor modes.
- Bulk select across pages (capped).
- Optional unsubscribe center grouping eligible incoming lists (not built).
- Light and dark mode, and accessible: tests target roles and labels.

---

## 12. Testing (E2E first)

How to run the suite and what it covers: [TESTING](TESTING.md). Design rules:

- **Harness:** boots a seeded local Worker with throwaway D1 and R2 per run.
  Inbound test messages go through `POST /cdn-cgi/local/email`, and the
  harness adds the `mx.cloudflare.net` Authentication-Results header that
  production would add. Test-only entry points stay out of the production
  bundle.
- **Test what users run:** a suite boots the one-click template config with
  no edits and goes through `/setup`.
- **Routine E2E uses the capture provider**, locally and on staging. A
  separate opt-in live smoke uses an onboarded sending domain and an
  operator-owned external mailbox outside verified Routing destinations, and
  records the provider ID, received Message-ID and correlated delivery event.
  Keep live sends outside ordinary CI, and record external observations
  separately from local results.
- **Required coverage** (API or browser):
  - ingest → thread → search → reply → forward; rules dry-run and live
  - OAuth: CIMD, DCR, PKCE, refresh reuse, revocation, max grant lifetime;
    every MCP operation by scope, plus `dry_run`
  - outbox: claim race, `deferred`, `uncertain`, lost acknowledgement with two
    similar sends (no automatic resend or guessed match); approval, schedule
    and cancellation races
  - delivery events: mixed per-recipient outcomes, a duplicate and a late
    deferred event
  - offboarding cascade, quotas and egress notifications
  - deletion removes visibility and FTS immediately; locked bytes purge after
    expiry, and a rebuild from a retained raw object cannot restore visibility
  - the same term searched in two mailboxes, then delete and rebuild;
    authorized IDs, counts and pages at each step
  - an unfamiliar participant's reference starts a separate thread; a trash
    rule on one message leaves earlier messages intact
  - §6.1 crash points and alias delivery, with action IDs checked after replay
  - a webhook receiver verifies a retry and a rotated signing key
- **Authorization matrix:** for each op, check anonymous, instance owner and
  admin, domain admin, mailbox owner, editor, reader, unrelated member and
  scoped agent. Exercise service principals outside their job or mailbox and
  delegated jobs after role removal, parent grant revocation or policy
  change. Check the resulting state for each denial.
- **Browser:** by role and label, desktop and phone. A styled-newsletter
  fixture must render with its inline styles applied (computed-style
  assertions) while the hostile corpus stays blocked. Security headers are
  checked on asset, success and error responses.
- **Security regressions:** hostile HTML that must not run script or load
  remote content; forged `Authentication-Results`; SSRF on webhooks,
  List-Unsubscribe, CIMD and the image proxy; References hijack; CRLF header
  injection; open redirect; Access JWT with wrong aud/iss/alg; content links
  within and after their lifetime, tampered, deleted and revoked; offline
  expiry, cold start, reconnect after revocation and a second account on the
  same device; zero unsubscribe requests on list-mail arrival or open.
- **Unit tests (failure-first, hand-calculated expectations) only for parsers
  and algorithms:** MIME edge cases, threading, `References` truncation, the
  search-query parser, the rule matcher, pattern validation, the loop
  detector, address canonicalization and the spam model. Property-test the
  threading, search, pattern and canonicalization code.
- **Gates:** abacus (lint 0 warnings, ABC budget, ratchet, tsc strict,
  secrets, dead code, cycles, dupes), file size cap, strict CSP, bundle
  budgets, and `db:check` that migrations equal the schema.

---

## 13. Security

[THREAT_MODEL.md](THREAT_MODEL.md) is the threat model: assets, boundaries,
scenarios and the open independent review. This section keeps the design
decisions behind it.

### 13.1 Agents acting on mail (accepted risk)

Anyone can send mail that an agent reads, and agents get full power by
choice. The design doesn't gate them. It keeps their actions visible and
reversible:

- Message content in results is marked as third-party data.
- **Every agent action goes in the audit log** with its grant id, with
  filtering and one-click revoke.
- Deletes go to Trash (purged after 30 days), so an agent mistake can be
  undone. Rule changes keep their previous version.
- **Kill switches:** per grant, and instance-wide in Settings (pause agent
  writes, pause outbound). The send budget (§7.3) also applies.
- Optional per-grant policies (§9.2) are there for less-trusted agents.

### 13.2 Rendering hostile HTML (decided: separate content origin)

**Why the iframe can't be inline (`srcdoc`):** a `srcdoc` iframe inherits a
copy of its parent's CSP ([HTML Standard › policy
containers](https://html.spec.whatwg.org/multipage/browsers.html#policy-containers)),
and an inner policy can only tighten it. The app's strict CSP (no inline
style) would block the `style=""` attributes and `<style>` blocks that nearly
all HTML email depends on. Mail clients that use `srcdoc` only get away with
it by dropping an app-wide CSP or allowing `'unsafe-inline'` app-wide.

**Design:**
- Message HTML is served by the same Worker on a **content origin** (a sibling
  hostname such as `mail-content.example.com`). After checking mailbox access,
  the app issues a signed **bearer URL** scoped to one message, attachment or
  image, its allowed use, the issuing principal and a five-minute expiry. A
  holder can reuse the intact link until expiry. The content host needs no
  login cookie. On redemption it checks the signature, scope, expiry, current
  issuer access and whether the resource still exists. Deletion or credential
  revocation therefore invalidates future fetches. Use
  `Cache-Control: no-store` and `Referrer-Policy: no-referrer`; exclude signed
  paths and query values from request logs and traces on this host.
- The **iframe** has `sandbox="allow-scripts"` and `src=<signed URL>`:
  - **no `allow-same-origin`**, so the frame gets an opaque origin and can't
    reach any origin's storage
  - **no `allow-popups`**, so a link our script doesn't catch is dead, not
    dangerous
- The **content origin's own CSP** is
  `default-src 'none'; style-src 'unsafe-inline'; img-src <content
  origin>/img/; script-src 'nonce-<random>'; base-uri 'none'; form-action
  'none'; sandbox allow-scripts; frame-ancestors <app origin>`.
  - This loosens inline style **only on the content origin**, as a scoped
    exception. The app origin keeps the strict CSP.
  - The email's own scripts are blocked: the sanitizer strips them, and they
    don't carry the nonce.
- One **nonce'd helper script** (ours) posts the content height to the parent,
  intercepts link clicks and posts the URL to the parent (which opens it with
  `noopener,noreferrer` after checking the scheme), and applies the reader's
  dark-mode and zoom preferences.
- **The sanitizer** runs on the content origin before serving. It strips
  active elements, `on*` attributes, forms, `<base>`, meta refresh and
  embedded frames.
- **Remote content is off by default.** After consent, each remote image
  goes through a short-lived, message-scoped link on the content origin's
  SSRF-guarded proxy (raster only, signature-checked, size and time capped, no
  SVG). CSS `url()`, `@import` and `<link>` are rewritten or stripped too.
  Automatic images need a per-reader sender preference and a passing sender
  DMARC verdict.
- **Attachments** are served from the content origin with
  `Content-Disposition: attachment` (inline only for raster images and PDF),
  `nosniff` and `CSP: default-src 'none'; sandbox`. Executables are flagged.

### 13.3 Web app hardening

- **App origin:** a strict CSP (no inline script or style), HSTS,
  `frame-ancestors 'none'`, `nosniff`, COOP, a Permissions-Policy and a
  referrer policy, applied at the common response boundary.
  `run_worker_first` makes sure they also reach static assets.
- **Same-origin guard** on cookie-authenticated mutations (`Sec-Fetch-Site`,
  falling back to `Origin`). Bearer endpoints are exempt.
- **Rate limits** on `/setup` and OAuth client registration, per client IP,
  with IPs hashed before they're logged. Sends are bounded by budgets (§7.3).
- **Server-side fetches** (webhooks, List-Unsubscribe POSTs, CIMD metadata,
  the image proxy) all use one fetch helper: https only, size and time caps,
  public DNS only (checked on every redirect), and the response treated as
  untrusted.
- **Header injection:** strip CRLF everywhere, and send only allowlisted
  headers.
- **Token storage:** refresh and API tokens are hashed. Signing keys are
  wrapped secrets. Nothing is logged with a secret value.
- **Cloudflare API credentials** are optional, per feature (§5), scoped to the
  installation account, and only edit Routing rules the tooling recorded.
- **Account blast radius:** a compromised account or agent spamming meets
  exact caps, the account-wide budget, complaint alerts,
  `E_ACCOUNT_SUSPENDED` handling and kill switches. The real cost is a
  suspended Cloudflare account, hence the dedicated account (§7.3).

---

## 14. Deploy, operate, upgrade

[DEPLOY.md](DEPLOY.md) is the runbook (Deploy button, guided CLI, domains,
upgrade, rollback, backups, recovery, usage and AUP). Constraints it must keep:

- **Deploy-to-Cloudflare button** is a first-class install path, and the
  suite runs the one-click config. The deploy command applies migrations by
  binding name before deploying. `SETUP_TOKEN` is the only required secret.
  The D1 jurisdiction is chosen when the database is created.
- **Self-check:** `/healthz` and the admin view report missing bindings,
  missing secrets, a schema version behind the code (for example when a
  Workers Builds push skipped migrations), a missing event subscription and
  Access misconfiguration.
- **Staging:** its own Worker, D1 and R2, with the capture provider.
  Releases record the previous Worker version and a D1 bookmark first.
- **A way back:** in-app feedback, a version-based update notice, a
  "staying up to date" section, the CHANGELOG with upgrade notes, and
  additive migrations.
- **Observability:**
  - Native invocation logs and traces are off in `wrangler.jsonc`. App logs carry IDs and outcome codes only:
    **never** addresses, subjects, content or signed URLs. No Sentry, since it
    would be a third party.
  - **Signals:** ingest latency, ingest failure depth, outbox age, deferred
    and uncertain counts, bounce and complaint rates, quota hits, D1 size,
    snapshot age and code-mode cost.
  - **Alerts** each have an owner and a runbook. They're delivered by Web Push or Cloudflare Notifications, **not by
    Edge Mail's own outbound mail**, which may be the thing that's broken.
  - Measure code-mode cost for representative agent tasks on staging.
  - Sends from Workers show as "dropped" in the Email Routing summary. That's
    expected.
- **Legal basics for self-hosters:** data location, a privacy notice
  ([PRIVACY](PRIVACY.md)), Cloudflare's acceptable-use policy binding the
  deployer, export and erasure, and dependency license notices.
- **Cost:** Workers Paid $5 a month, which includes 3,000 sends. D1, R2 and
  Queues usage should fit the included allotments for one trust circle
  (§8.4). Dynamic Workers: 1,000 a month included, then per Worker per day.

---

## 15. Risks

1. **Outbound use and provider fit.** Cloudflare is the default for the
   transactional business workload in §1. A deployment with a broader sending
   use case would need a suitable relay through §7.4 and account for its
   costs.
2. **Two beta dependencies.** Email Sending and Dynamic Workers (code mode)
   are both public betas. Each sits behind an interface, with a smoke check on
   send and on `execute`.
3. **Account blast radius.** Quota, reputation and suspension are per
   Cloudflare account (§7.3). The mitigation is a dedicated account plus abuse
   alerts.
4. **Deliverability** of new domains: a conservative daily quota at first,
   SPF/DKIM/DMARC set up during onboarding, a warm-up period, and bounce and
   complaint events (§7.3).
5. **`email()` failure behaviour.** Measured (§2); the minimal handler (§6.1)
   keeps the pre-receipt window short.
6. **D1 10 GB cap.** The index is bounded (§8.3), the capacity is measured
   (§8.4), and the design is ready for sharding.
7. **Scope creep.** Each phase ships something usable.

---

## 16. Decisions

- **Cloudflare Access** for sign-in, with any IdP.
- **Built-in OAuth server** for MCP; the Access IdP provides agent sign-in,
  with no direct IdP coupling.
- **MCP code mode** (`search` + `execute`).
- **Agents have full power by default**, with optional gates (§9.2, §13.1).
- **Outbound default:** Cloudflare Email Sending for transactional business
  correspondence, from a dedicated sending subdomain.
- **Mailboxes only.** Apps keep their own transactional sending (§1
  non-goals).
- **Shared-mailbox state is per mailbox.**
- **Web/PWA plus MCP. No IMAP** ([feasibility](docs/IMAP.md)).
- **The whole UI is a React SPA**, on the stack in §11.1.
- **Domain-agnostic.** Nothing about any domain is in source or config
  templates. Domains are added at runtime (§5).
- **Deploy-to-Cloudflare button** is a first-class install path (§14).
- **Marketing email lives in a separate service**, with no integration beyond
  §1.
- **Email HTML is served from a separate content origin** (§13.2).
- **`email()` is minimal**: persist the receipt, run eligible immediate relay
  rules, then queue ingest (§6.1).
- **Bounce and delivery events** are wired in (§7.3).
- **A dedicated Cloudflare account** is recommended per instance (§7.3).
- **Daily snapshots** plus a restore drill (§8.5).
- **Persistent egress always notifies** the owner (§9.2).
- **AI features:** model access is configured in external agents; Edge Mail
  provides mailbox-scoped context and draft APIs for external clients. The reader shows actual drafts for human review. Generation prompts and pending-agent states belong in the external client.
- **Catch-all:** reject unknown addresses, with catch-all opt-in per
  dedicated apex domain.
- **Retention:** keep forever. Spam and Trash purge after 30 days.
- **Deferred until there is demand** (reviewed against MailFlare, Nov 2026):
  JMAP as a separate protocol and credential design; Resend or SES as
  additional providers, each with its own inbound authentication, delivery
  events, limits and rollback; IMAP migration and Google Contacts import;
  localized and right-to-left UI; catalog packaging. Out of scope: a standalone
  file store or public sharing, a separate calendar or booking product, and
  Docker or alternate SQL and object stores (Workers, D1 and R2 only).
- **Repo and license:** public, MIT. **Package manager:** pnpm (pinned in
  `package.json`).

---

## 17. Phases (each ships and stays working)

| Phase | Ships | Done when | Status |
|---|---|---|---|
| **0 Skeleton and spikes** | Repo, harness, capture staging, one-click template, Access JWT verification, `run_worker_first`, setup, users, roles, scoped job principals, domains, mailboxes, addresses, durable receipt, reconciliation and read-only inbox. The §2 receipt and Message-ID spikes. | An interrupted Bcc delivery recovers with its envelope. Two alias receipts produce one inbox message. The authorization matrix covers service jobs. SMTP observations and the provider ID mapping are recorded. | Shipped (0.1.0) |
| **1 Daily driver** | Threading with `References` truncation, compose, reply, reply-all and forward, outbox states and the error table, undo, drafts, attachments, search, labels, archive, spam and trash, identities, content origin with sanitizer and image proxy, delivery events, badges and suppressions, PWA, push, Live, daily snapshots and restore drill, observability, capacity measurement, MX cutover runbook, domain onboarding | The §8.5 restore drill and §5 MX rollback rehearsal pass on staging. One domain handles transactional business mail for a week. | Features shipped (0.1.0). Open: a week of real business mail on one domain (the live trial covered one day of fictional receipts). |
| **2 Rules and forwarding** | Rule engine with versions and dry-run, safe patterns, relay and resend forwarding, egress destinations with verification, loop guards, RFC 3834 auto-reply, screener, learning spam filter | "From X → label and forward to my other address" works. A forwarding loop is caught in a test. | Shipped (0.1.0) |
| **3 Agents** | OAuth AS, code-mode MCP over every op (bulk, `dry_run`, uploads by reference, `changes_since`, `message_explain`, `audit_undo`), API tokens, REST and OpenAPI, webhooks, audit view, egress notifications, optional grant policies, code-mode cost measured | Claude Code triages 200 messages, replies, files mail and writes a rule in one `execute`. The audit view identifies each action, undo reverses eligible writes, and revoking a parent grant stops its child credentials and delegated work. | Features shipped (0.1.0). Open: code-mode cost measurement. |
| **4 People** | Invites, mailbox sharing, domain admins, the offboarding cascade, max grant lifetime, the admin and audit UI, per-user notification settings | A second person uses their own mailbox and a shared one. Removing them revokes everything. The matrix is green. | Features shipped (0.1.0), covered by the browser journeys. Open: a real second person on their own and a shared mailbox. |
| **5 Polish** | mbox import and export, snooze, scheduled send, follow-up nudges, templates, contacts, `.ics` preview and RSVP, incoming-list unsubscribe, disposable addresses with leak tracking, `message_wait`, reply-through, erasure, external agent workflows, DMARC report dashboard, MTA-STS and TLS-RPT | An mbox from another provider imports and is searchable, and capacity is re-measured at that size. | Features shipped (0.1.0; full RSVP in 0.2.8). Open: capacity re-measurement at import scale. |
| **6 Public release** | Public repo with a working Deploy button, the a-way-back features, README, DEPLOY, THREAT_MODEL, ARCHITECTURE and TESTING docs, legal notes, external security review | A friend deploys their own instance from the README alone, on their own domain and Cloudflare account. | Public preview shipped (0.1.0). Open: independent security review (scope in [THREAT_MODEL](THREAT_MODEL.md)) and the README-only friend deploy. |

---

## 18. Borrowed from (inspiration; copy code only with attribution)

File-level details come from reviews of each project; re-read any mechanism
before copying it. The orange-inbox review covered a fork, not the upstream.

| Project | License | What we take |
|---|---|---|
| [mailcove](https://github.com/JacobPritchett/mailcove) | MIT | Threading with anti-hijack, message-scoped rules, search-operator grammar, image proxy with HMAC URLs and an SSRF guard, the no-popups sandbox reasoning (its iframe works only because it sets no app-wide CSP), CF Routing onboarding with an ownership registry, raw-input guard, CRLF hygiene, undo send, DMARC-gated List-Unsubscribe, UX breadth |
| [cf-mailroom](https://github.com/wong2/cf-mailroom) | Apache-2.0 | Fail-closed Access JWT verification, an OAuth AS with consent bound to the Access identity, scope-gated tool registration, durable idempotent send attempts, daily send caps, untrusted-content tool descriptions, the Auto-Submitted guard |
| [orange-inbox](https://github.com/InventiveHQ/orange-inbox) | MIT | Users × mailboxes × roles schema, aliases with their own From and signature, additive rule-kind JSON, trusted authserv-id parsing, the sender hold queue, attachment-risk flags, D1 overflow sharding (later). **Not** its auth. |
| [saasmail](https://github.com/choyiny/saasmail) | Apache-2.0 | MCP scopes, re-checking the client and grant on every call, resend forwarding with loop guards, HMAC webhooks |
| [openmail-serverless](https://github.com/CssEoCAO/openmail-serverless) | Apache-2.0 (a saasmail fork; attribute shared code to saasmail) | Send budgets, per-sender provider routing, signed reply-through addresses. **Not** its CSP: it allows `'unsafe-inline'` app-wide. |
| [dearagent](https://github.com/panda-sandeep/dearagent) | **AGPL-3.0**: ideas only, **never copy code** | `wait_for_message`, disposable and TTL addresses, the agent-inbox ergonomics |
| [cloudflare_temp_email](https://github.com/dreamhunter2333/cloudflare_temp_email) | MIT | Remote-content policy and its XSS test corpus. Its "ReDoS cap" is only a 200-character limit; our pattern validation is our own. |

Code copied from an Apache-2.0 project keeps its license header and is listed
in a `THIRD_PARTY_NOTICES.md`, created with the first such copy.
