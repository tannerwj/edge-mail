# Mailbox guide

## Forwarding mail

Open **Settings → Mail handling → Mail rules** and choose the mailbox. Mailbox owners can add a forwarding destination. Run `pnpm destination:verify --check WORKER ID` to preview verification, then use `--apply` to ask Cloudflare to send its confirmation email. After the recipient follows the link, repeat the apply command and refresh verification in Settings.

Create a rule, choose **Forward**, and select a verified address. Relay keeps the original sender and requires header-only conditions. Queued resend uses the mailbox sender and includes the complete original as a downloadable attachment. Both require trusted DMARC authentication, skip lists and automatic mail, reject local destinations and stop returned loop-marked messages. The per-mailbox limit is 20 forwards per envelope sender per hour. Staging captures configured sends. Disable the rule or destination to stop future work. A submitted message may already be on its way.

For newsletters, expand **Newsletter rule preset** in Mail rules, select a mailbox and preview recent matches. The rule labels new mail with a List-ID header. Choose **Also skip the inbox** before saving to archive matches as they arrive. Disable the saved rule under **Manage Label newsletters** to stop future routing.

### Enable sending during installation

Add `--sender receipts@dispatch.example.com --sending-mailbox support@example.com` to both the preview and apply commands. Choose a dedicated sending subdomain under an active Cloudflare zone. The preview lists the provider's proposed bounce MX, SPF, DKIM and DMARC records. Apply onboards that subdomain, binds the exact From address, and subscribes the instance's delivery queue to that subdomain's events. The reply mailbox must be created in Settings and connected for inbound delivery. Later upgrades read the sender from the deployed Worker. To install an inbox for receiving only, omit both flags on the first install.

Sending consumes the account's Email Sending quota. The event and dead-letter queues may incur Queue operations. To roll back an upgrade, restore the printed Worker version. Cloudflare retains the sender and its DNS records. Retire those through Email Sending once all clients using the sender have been disconnected.

### Move mail between providers

A mailbox owner can open **Settings → Mail data → Import and export mail**, choose the destination and select original EML files or mbox archives. Gmail Takeout’s mail export imports as mbox. Leave the tab open during import. Retrying the same selection skips messages already stored. Individual messages can be up to 25 MiB. Messages keep their original dates and MIME attachments. Historical imports skip delivery rules. Use **Export mbox** for another mail client or **Export originals, labels and rules** for a ZIP containing individual EML files and JSON metadata. Archives contain private mail. Choose a local destination you control.

### Device notifications

Open **Settings → Preferences → Device notifications** on each device. Choose security changes alone or include mail arrivals and grant the browser permission. On iPhone, install the app on the Home Screen first. Edge Mail generates the VAPID identity on first use, encrypts the private key and device subscription in D1, and omits senders and subjects from notification text. Restored instances require a fresh subscription. An owner can undo or acknowledge a connected agent’s automatic delivery rule directly from the mailbox banner.

### Add another From address

Repeat `--identity orders@dispatch.example.com=support@example.com` on the guided CLI installer to authorize an additional From address for one reply mailbox. Supply the same options to preview and apply. An upgrade keeps existing identities. Remove one with `--remove-identity orders@dispatch.example.com`. Every sending subdomain receives its own DNS check and event subscription. The Worker binding allows only the configured senders. An owner can write a signature for each address in Settings. A writer chooses the From address and whether to include its signature in Compose.

### Connect a webhook receiver

In **Settings → Agents & integrations → Webhooks**, select a mailbox, enter a public HTTPS endpoint and choose the events your application needs. Copy the signing key directly to the receiver's secret store. The delivery log shows retries. **Disable webhook** cancels outstanding deliveries. Agent registrations appear in the mailbox owner's activity feed.

Verify the hexadecimal HMAC-SHA256 signature using the displayed key as UTF-8 text. Sign the timestamp, a period, the delivery ID, another period and the exact request body. Read the values from `Edge-Mail-Timestamp`, `Edge-Mail-Delivery`, `Edge-Mail-Key-Version` and `Edge-Mail-Signature` (which starts with `sha256=`). Reject stale timestamps, compare signatures in constant time, and deduplicate successful deliveries by ID. Return a 2xx response after accepting the event. Key rotation gives outstanding deliveries one hour to use the previous key. A failed delivery gets up to eight attempts. The payload identifies the mailbox and resource. Use a separately authorized read credential when the receiver needs message content.

### Invite another person

Open **Settings → People & access → People and invitations**, enter their Cloudflare Access sign-in email, and select their instance role. Choose a shared mailbox and a mailbox role. If the mailbox can send, you can queue an invitation from that mailbox. A second sign-in email can point to the same person. Disabling the person covers all their sign-in addresses.

For an installation using the guided CLI's exact-email Access policy, run `pnpm access:member --check WORKER person@example.com`, then repeat with `--apply`. The helper checks the installation record, active account, local user and existing policy. Use `--remove` with the same commands to remove one sign-in address at the Access gate. If your organization manages access through an identity-provider group or custom policies, maintain membership there. The mailbox link in an invitation always requires sign-in.

For a dedicated apex, preview `pnpm domain:connect --check example.com worker-name --catch-all`, then use `--apply`. Unknown recipients are rejected until you choose a policy in Settings. Every new disposable address on that apex can then receive immediately. The installer records the original rule before changing it. To roll back, run the same preview and apply with `--disconnect --catch-all`. Shared zones and subdomains can use `--only address@example.com` to provision one exact route.

In **Settings → Delivery & operations → Delivery budgets and alerts**, owners control monthly instance and daily user limits, pause agent writes or all outbound mail, and acknowledge delivery alerts. To display hourly provider totals, add an optional account-scoped Analytics Read Worker secret named `ACCOUNT_ANALYTICS_TOKEN`. For **Suppressed recipients**, add the optional Worker secret `SUPPRESSION_API_TOKEN` with Email Sending Edit for this account. The app lists the selected sending domain and asks for confirmation before removing a mutable suppression. The local sending limits operate with either integration disconnected.

To collect DMARC aggregate reports, open **Settings → Delivery & operations → DMARC aggregate reports**, select a mailbox for the policy domain and start collection. Publish its address as the `rua=mailto:` destination in the domain’s DMARC record. The dashboard shows authenticated reporting domains, alignment totals and dispositions, with links to the received originals. It handles XML and bounded gzip or ZIP attachments. Stopping collection preserves the reports already received.

For queued resends, the rule owner can enable **Allow one reply through the mailbox**. The verified destination can send one authenticated text reply to the original author within seven days. Connect a catch-all on the dedicated receiving domain or ensure the provider routes plus tags to the Worker. Disabling the destination or replacing the rule also cancels outstanding reply permissions.

## Work with external agents

Open **Settings → Agents & integrations** for the MCP URL, HTTP example, and connected-agent permissions. Use your agent’s MCP client or the HTTP API. You configure the model and its credentials in the agent you run.

A private reply draft appears in the original conversation. **Continue editing** opens it in Compose, where you can review the From address and recipients, send, schedule, or discard it.

Choose **Request a draft** in a conversation, or set a mailbox rule to request one for matching arrivals. The reader shows whether the request is waiting, in progress, ready, skipped, or failed. You can retry failed or skipped requests. Open **Review draft** to see all recipients, the text and attachments. Send or discard from the review, or continue editing in Compose. Send and discard use the existing undo actions.

### Run an external draft worker

1. Open **Settings → Agents & integrations**. Give the connector **Read mail** and **Save and edit drafts** for the selected mailbox. Use **Test connection** to check the token. The credential reads requests created under its sign-in, including the rules that person owns.
2. Set `EDGE_MAIL_URL`, `EDGE_MAIL_MAILBOX` (the mailbox ID), and `EDGE_MAIL_TOKEN` in the runner’s environment through your secret manager. Check the connection with `node scripts/draft-runner.mjs --check`.
3. Start the runner with `node scripts/draft-runner.mjs /path/to/your-adapter`. The adapter receives a JSON object containing `message` and `thread` on standard input. It prints either `{"outcome":"skipped"}` or `{"outcome":"ready","body":"Reply text"}`. Any model access belongs to that adapter. The runner clears the mail token from the adapter environment.
4. Try it on a fictional thread. Request a draft, confirm the status changes, and review the result. A failed adapter produces a failed request. If the runner stops before finishing, its five-minute lease expires and another runner can claim the same request.

Custom integrations can call `draft_request_claim` and `draft_request_finish` through either MCP or HTTP. Completion uses the request ID and lease. The server atomically saves the ready draft and marks the request complete, including when a completion is retried. Edge Mail derives the original reply recipients and subject. The **Agent reply requested** label and the previous draft API remain available for existing connectors.

## Working through mail

On a phone, use the breadcrumbs or open the navigation drawer to switch inboxes or folders. Collapse **Pinned** when you need more room. Expand **Browse mail** above the current mailbox’s folders to find workspace, domain, and mailbox links. Open **Account** for settings, sidebar editing, hidden items, and sign out. Settings uses the same dropdown pattern to switch sections and domain setup pages. A tap outside its choices closes the picker. Compose opens below the phone’s top bar and fits the visible viewport when the keyboard opens.

Use **Find mailbox or folder** in the sidebar or phone navigation drawer to jump by mailbox name, address, alias, or folder. Combine a folder with an address to distinguish pins such as several Archive folders. Press Enter to open the first match. In **All inboxes**, the mailbox chip shows the full address when two mailboxes share a name.

Use **All inboxes** or expand **By domain** to read and search across mailboxes. **Attachments** under Workspace lists the files themselves across your accessible mailboxes, including Sent and Archive. Rows show the file name, reported type, size, and message date. Preview supported images and PDFs or download any file directly. The subject opens the source message. Spam and Trash attachments are available from their original messages. Use **Search in** to switch between all inboxes, a domain, and one mailbox while keeping your query. The sliders open filters for sender, recipient, subject, status, attachments, dates, folder, and label. Tap a filter to edit it, use its × to remove it, or choose **Clear filters** to keep only your search words. You can also type search operators in the search field. Select a message with its checkbox to open bulk actions. Compose lets you change the sending mailbox while keeping your unsent text and files. Replies use the mailbox that received them. Archive and bulk triage offer Undo. In Preferences you can enable mark-on-open for shared mail you can edit. Drag the divider between the conversation list and the reader to resize it, or focus it and use the arrow keys. Edge Mail remembers the width on this device. **Approvals** opens outstanding requests you can review. Search operators appear as removable filters, and the URL reopens the same search.

Open a row in **Drafts** to resume writing in Compose. In **Scheduled**, use **Change time** to keep the same message with a new delivery time, or **Cancel & edit** to stop the send and reopen the draft. **Outbox** shows send attempts and available recovery actions. **Sent** lists conversations by recipient and flags reported delivery failures and spam complaints. In Drafts, Scheduled, and Outbox, **Filter this list** matches the displayed rows. Combined Drafts, Scheduled, and Sent show the mailbox on each row.

Compose saves changes in the background. Use the **Formatting** icon to show the rich-text toolbar. Edits appear directly in the message. **Templates** reuses a saved subject and body, **Contacts** adds a recipient to To, and the arrow next to **Send** opens scheduling. On desktop, the composer can be pinned, moved, expanded, or minimized. To report an issue from any screen, use **Feedback** at the top right. You can review the screen name and recent request status before sharing them.

Under **Settings → Mail → Mail rules**, add one or more conditions and choose whether all or any must match. Combine a label with actions such as skipping Inbox, marking read, or starring. Mailbox owners can use **Never send to Spam** to skip sender review and learned spam classification for matching mail. DMARC quarantine and sender blocks still apply. Choose **Vacation reply** to set a message, optional start and end times, and a per-sender reply interval. The response applies to eligible incoming mail by default.

Use **Message actions** to mute a conversation or, as a mailbox owner, block a sender. Blocked senders go to Spam on future arrivals. **Contacts → Groups** in Compose lets you share a named address list with mailbox members and add its addresses to To or Bcc. Open a calendar invitation and choose **Add to calendar (.ics)** to download the original for your calendar app. The RSVP controls prepare a separate reply for review.


In the reader, the top row holds filing, reminders, and **Message actions**. Open that last menu for delivery records, rule history, or printing. Attachment names and their preview and download controls appear below the message body. Settings pages offer direct jumps to their major groups, and **Find a setting** can take you straight to individual controls such as **Add mailbox**.

An instance owner can rename the app and browser tab under **Settings → Preferences → Workspace name**.

Choose **Addresses** to open the mailbox’s Addresses sidebar. Receiving aliases deliver to that mailbox. From addresses can be selected in Compose. Use a short note to remember what an address is for. In **Mailboxes & domains**, the directory can find the right mailbox by name, address or alias. Open the setup page for a domain to see the last observed inbound delivery and outgoing provider acceptance or local capture. Connecting a route with the CLI records the verified routing rules. Refresh DNS to refresh the observations. The DMARC section shows a published policy and whether the queried name has an aggregate report destination. The delivery reports screen shows data only after collection is enabled and authenticated reports arrive.

## Send and read OpenPGP mail

Open a new draft and choose the lock beside **Subject**. Enter one recipient, the private subject and message, and the recipient’s armored public key. Compare the displayed fingerprint through a trusted channel before you choose **Encrypt draft**. Add your own public key if you want to decrypt the Sent copy. The encrypted draft can be scheduled, sent or discarded. Start a fresh encrypted draft to change its text or recipient.

Select **Open encrypted message** in a PGP/MIME or inline OpenPGP message. Paste your armored private key and enter its passphrase if it has one. Edge Mail shows decrypted text and offers local downloads for attachments inside incoming PGP/MIME. The reader leaves sender identity unverified. You manage your own keys and recovery copies.

The browser keeps the private text, passphrase, and private key local. The server handles the encrypted MIME and the outer routing headers, including any subject an incoming sender left outside encryption. Outgoing encrypted messages use **Encrypted message** as their outer subject. Search and agents can use ordinary mail and the visible outer metadata of encrypted mail. The first send flow supports plain text and one recipient.

## Send feedback to the project

Choose the **Feedback** icon beside the Edge Mail logo from any screen. Pick a category and describe the problem or suggestion in 200 characters. You can add steps to reproduce it. The form can include the current screen and a recent request error status. **Review feedback** shows exactly what will be sent, including your installed version. Choose **Send privately** to share them with the Edge Mail maintainer. Their authorized coding agents can read reports and maintainer replies to investigate fixes. Leave mailbox contents, addresses and credentials out of both fields.

In **Your reports**, choose **Check for reply** for a status update, a private reply or a linked GitHub issue. Receipts live in the same browser profile under your sign-in. Clearing site data or rotating the installation's setup secret loses access to earlier replies. A failed send can be retried with the original receipt. You can also open a public issue on GitHub.

## Working across mailboxes

Open **All drafts**, **All scheduled** or **All sent** in Workspace. Drafts and schedules show your own work in mailboxes you can edit. Each row names its mailbox. Opening a draft or cancelling a reversible scheduled send returns to its original sending identity. All sent shows the shared sent copies you can read.

In a shared conversation, choose **Claim conversation** to tell colleagues you are handling it. Your name appears in the reader and list. Choose **Release claim** to hand it back. A claim coordinates replies and leaves ordinary reading and replying available to colleagues.

Open **Conversation** in a message and expand an earlier reply to read its text in place. The subject opens the full message. **Jump to latest unread** opens the newest unread reply when it is elsewhere in the thread.

On a phone, the inbox row’s **Conversation actions** button can archive the conversation or snooze it until tomorrow at 9 AM local time. Both actions offer **Undo**. To use gestures, enable **Swipe inbox rows on this device** in Preferences. Swipe right to archive or left to snooze. The reader’s back swipe and the inbox’s pull-to-refresh still work.
