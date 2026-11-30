import type { Entry } from "./catalog";

export const draftCatalog: Entry[] = [
  {
    name: "draft_request_claim",
    scope: "mail.draft",
    description: "Lease the next reply request for this mailbox for five minutes",
    fields: ["mailbox", "dry_run"],
    mailbox: true,
    write: true,
  },
  {
    name: "draft_request_finish",
    scope: "mail.draft",
    description:
      "Finish a leased request as ready, skipped, or failed. Ready requires the reply body.",
    fields: ["mailbox", "id", "lease", "outcome", "body", "dry_run"],
    mailbox: true,
    write: true,
  },
  {
    name: "draft_list",
    scope: "mail.read",
    description: "List your private drafts, optionally scoped to a conversation",
    fields: ["mailbox", "thread"],
    mailbox: true,
  },
  {
    name: "draft_create",
    scope: "mail.draft",
    description: "Create a private draft. Set message to reply in its conversation.",
    fields: [
      "mailbox",
      "message",
      "reply_all",
      "to",
      "cc",
      "bcc",
      "from",
      "subject",
      "body",
      "idempotency_key",
      "dry_run",
    ],
    mailbox: true,
    write: true,
  },
  {
    name: "draft_update",
    scope: "mail.draft",
    description: "Update a private draft at the selected revision",
    fields: ["mailbox", "id", "revision", "content", "dry_run"],
    mailbox: true,
    write: true,
  },
  {
    name: "draft_send",
    scope: "mail.write",
    description: "Submit a private draft once",
    fields: ["mailbox", "id", "revision", "idempotency_key", "scheduledFor", "dry_run"],
    mailbox: true,
    write: true,
  },
];
