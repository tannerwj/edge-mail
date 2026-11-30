import type { Entry } from "./catalog";
const mailboxTools: [string, string, string[], boolean][] = [
  ["label_create", "Create a persistent mailbox label", ["label"], true],
  ["label_delete", "Remove a mailbox label from all messages", ["label"], true],
  ["signature_list", "Read configured sending identities and their signatures", [], false],
  [
    "signature_set",
    "Set a signature on a configured sending identity",
    ["from", "signature"],
    true,
  ],
  ["vacation_list", "List vacation-reply rules", [], false],
  [
    "vacation_set",
    "Create or update a vacation reply at a revision",
    ["id", "revision", "name", "enabled", "days", "text", "starts_at", "ends_at"],
    true,
  ],
];
export const mailboxCatalog: Entry[] = mailboxTools.map(
  ([name, description, fields, write]): Entry => ({
    name,
    description,
    fields: ["mailbox", ...fields, ...(write ? ["dry_run"] : [])],
    write,
    mailbox: true,
    scope: write ? "mail.write" : "mail.read",
  }),
);
