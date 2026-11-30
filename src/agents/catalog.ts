import { mailboxCatalog } from "./mailbox-catalog";
import { draftCatalog } from "./draft-catalog";
import { directoryCatalog } from "./directory-catalog";
import type { Scope } from "./grants";
export type Entry = {
  name: string;
  scope: Scope;
  description: string;
  fields: string[];
  write?: boolean;
  mailbox?: boolean;
};
const libraryEntries: [string, string, string[]][] = [
  ["contact_group_list", "List named contact groups", []],
  [
    "contact_group_save",
    "Save a group with up to 50 comma-separated addresses",
    ["name", "addresses"],
  ],
  ["contact_group_remove", "Remove a named contact group", ["name"]],
  ["contact_list", "Find contacts in a mailbox", ["q"]],
  ["template_list", "List your private compose templates", []],
  ["contact_save", "Save a named mailbox contact", ["address", "name"]],
  ["contact_remove", "Remove a mailbox contact", ["address"]],
  ["template_save", "Save a private compose template", ["name", "subject", "body", "rich"]],
  ["template_remove", "Remove one of your private compose templates", ["id"]],
];
export const catalog: Entry[] = [
  ...mailboxCatalog,
  ...directoryCatalog,
  {
    name: "send_quota_get",
    scope: "admin",
    description:
      "Read live local recipient usage by mailbox and user, with a timestamped optional account sample",
    fields: [],
  },
  {
    name: "metrics_summary",
    scope: "admin",
    description: "Read instance operations and storage usage",
    fields: [],
  },
  {
    name: "suppression_list",
    scope: "admin",
    description: "List suppressed recipients for an instance sending domain",
    fields: ["domain", "cursor"],
  },
  {
    name: "address_create_disposable",
    scope: "mail.write",
    description: "Create a revocable receiving address for a mailbox",
    fields: ["mailbox", "label", "ttl_hours", "dry_run"],
    write: true,
    mailbox: true,
  },
  {
    name: "address_disable_disposable",
    scope: "mail.write",
    description: "Revoke a disposable receiving address",
    fields: ["mailbox", "address", "dry_run"],
    write: true,
    mailbox: true,
  },
  {
    name: "address_list_disposable",
    scope: "mail.read",
    description: "View disposable addresses and their first recorded envelope sender",
    fields: ["mailbox"],
    mailbox: true,
  },
  ...libraryEntries.map((entry) => {
    const [name, description, fields] = entry;
    const write = !name.endsWith("_list");
    return {
      name,
      description,
      fields: ["mailbox", ...fields, ...(write ? ["dry_run"] : [])],
      scope: write ? ("mail.write" as const) : ("mail.read" as const),
      mailbox: true,
      write,
    };
  }),
  ...[
    {
      name: "thread_mute",
      description: "Archive future replies in the selected conversations",
      extra: ["muted"],
    },
    {
      name: "thread_snooze",
      description: "Hide conversations from the inbox until a future time, or clear their snooze",
      extra: ["at"],
    },
    {
      name: "thread_follow_up",
      description: "Set or clear a follow-up, optionally only if nobody replies",
      extra: ["at", "if_no_reply"],
    },
  ].map(({ name, description, extra }) => ({
    name,
    description,
    fields: ["mailbox", "ids", ...extra, "dry_run"],
    scope: "mail.write" as const,
    mailbox: true,
    write: true,
  })),
  {
    name: "webhook_list",
    scope: "mail.read",
    description: "Inspect mailbox webhook destinations and delivery logs as an owner",
    fields: ["mailbox"],
    mailbox: true,
  },
  ...["create", "rotate", "disable"].map((action) => ({
    name: "webhook_" + action,
    scope: "mail.write" as const,
    description:
      {
        create: "Register a signed event receiver",
        rotate: "Rotate a webhook signing key",
        disable: "Stop webhook delivery",
      }[action] || "",
    fields:
      action === "create" ? ["mailbox", "url", "events", "dry_run"] : ["mailbox", "id", "dry_run"],
    mailbox: true,
    write: true,
  })),
  {
    name: "upload_create",
    description: "Reserve a short-lived URL for a checksummed attachment",
    scope: "mail.write",
    fields: ["mailbox", "size", "name", "sha256", "dry_run"],
    mailbox: true,
    write: true,
  },
  {
    name: "thread_get",
    scope: "mail.read",
    description: "Read a page of message summaries in a conversation",
    fields: ["mailbox", "id", "after"],
    mailbox: true,
  },
  {
    name: "changes_since",
    scope: "mail.read",
    description: "Read mailbox changes after a cursor. Omit mailbox for all authorized mailboxes.",
    fields: ["mailbox", "cursor"],
    mailbox: false,
  },
  {
    name: "message_wait",
    scope: "mail.read",
    description: "Wait for a new arrival using mailbox search syntax for up to 25 seconds",
    fields: ["mailbox", "cursor", "filter", "timeout", "address"],
    mailbox: false,
  },
  {
    name: "thread_mark",
    scope: "mail.write",
    description: "Mark all messages in chosen conversations read or unread",
    fields: ["mailbox", "ids", "read"],
    mailbox: true,
    write: true,
  },
  {
    name: "thread_archive",
    scope: "mail.write",
    description: "Archive selected conversations",
    fields: ["mailbox", "ids"],
    mailbox: true,
    write: true,
  },
  {
    name: "thread_spam",
    scope: "mail.write",
    description: "Move selected conversations to Spam",
    fields: ["mailbox", "ids"],
    mailbox: true,
    write: true,
  },
  {
    name: "thread_trash",
    scope: "mail.write",
    description: "Move selected conversations to Trash",
    fields: ["mailbox", "ids"],
    mailbox: true,
    write: true,
  },
  {
    name: "thread_label",
    scope: "mail.write",
    description: "Add or remove a label from selected conversations",
    fields: ["mailbox", "ids", "label", "remove"],
    mailbox: true,
    write: true,
  },
  {
    name: "label_list",
    scope: "mail.read",
    description: "List labels in this mailbox",
    fields: ["mailbox"],
    mailbox: true,
  },
  {
    name: "identity_list",
    scope: "mail.read",
    description: "List this mailbox and its aliases",
    fields: ["mailbox"],
    mailbox: true,
  },
  {
    name: "outbox_get",
    scope: "mail.read",
    description: "Inspect your own outbox item",
    fields: ["mailbox", "id"],
    mailbox: true,
  },
  {
    name: "rule_history",
    scope: "mail.read",
    description: "Read rule versions and observed runs",
    fields: ["mailbox", "id"],
    mailbox: true,
  },
  {
    name: "rule_upsert",
    scope: "mail.write",
    description: "Save a versioned mailbox rule",
    fields: ["mailbox", "id", "revision", "document", "dry_run"],
    mailbox: true,
    write: true,
  },
  {
    name: "rule_disable",
    scope: "mail.write",
    description: "Disable a mailbox rule at the specified revision",
    fields: ["mailbox", "id", "revision", "dry_run"],
    mailbox: true,
    write: true,
  },
  {
    name: "rule_delete",
    scope: "mail.write",
    description: "Compatibility alias for rule_disable. Preserves revision history.",
    fields: ["mailbox", "id", "revision", "dry_run"],
    mailbox: true,
    write: true,
  },
  {
    name: "rule_test",
    scope: "mail.write",
    description: "Preview a rule against recent mail",
    fields: ["mailbox", "document", "dry_run"],
    mailbox: true,
  },
  ...draftCatalog,
  {
    name: "whoami",
    scope: "mail.read",
    description: "Inspect the current grant and identity",
    fields: [],
  },
  {
    name: "mailbox_list",
    scope: "mail.read",
    description: "List mailboxes available to this grant",
    fields: [],
  },
  {
    name: "thread_search",
    scope: "mail.read",
    description:
      "Search mailbox conversations. Operators include from:, to:, subject:, label:, in: or folder:, is:, has:attachment, before:, after:, older_than:, newer_than:, larger:. Pass next as cursor for another page.",
    fields: ["mailbox", "q", "cursor"],
    mailbox: true,
  },
  {
    name: "message_get",
    scope: "mail.read",
    description: "Read a message and its visible conversation",
    fields: ["mailbox", "id", "offset"],
    mailbox: true,
  },
  {
    name: "attachment_get",
    scope: "mail.read",
    description: "List attachment names or request an isolated download link",
    fields: ["mailbox", "id", "part"],
    mailbox: true,
  },
  {
    name: "message_explain",
    scope: "mail.read",
    description: "Explain sender screening, authentication, delivery address and rules",
    fields: ["mailbox", "id"],
    mailbox: true,
  },
  {
    name: "rule_list",
    scope: "mail.read",
    description: "List effective rules in evaluation order",
    fields: ["mailbox"],
    mailbox: true,
  },
  {
    name: "message_triage",
    scope: "mail.write",
    description: "Apply one organization action to up to 200 messages",
    fields: ["mailbox", "ids", "field", "value", "dry_run"],
    write: true,
    mailbox: true,
  },
  {
    name: "audit_list",
    scope: "mail.read",
    description: "List your recent actions in a mailbox",
    fields: ["mailbox"],
    mailbox: true,
  },
  {
    name: "audit_undo",
    scope: "mail.write",
    description: "Undo one eligible action if the affected state still matches",
    fields: ["mailbox", "id", "dry_run"],
    write: true,
    mailbox: true,
  },
  {
    name: "token_create",
    scope: "admin",
    description: "Delegate a narrower credential",
    fields: ["name", "scopes", "boxes", "days", "policy"],
    write: true,
  },
];
