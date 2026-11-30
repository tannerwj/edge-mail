import type { Entry } from "./catalog";
const operations: [string, string, string[]][] = [
  [
    "identity_create",
    "Assign a Worker-approved sending address to a mailbox. Replies go to that mailbox.",
    ["mailbox", "from"],
  ],
  ["domain_list", "List receiving domains with observed wiring state", []],
  ["domain_status", "Refresh public DNS and routing status for a receiving domain", ["name"]],
  [
    "domain_remove",
    "Remove a domain after removing its mailboxes. Requires confirm equal to name",
    ["name", "confirm"],
  ],
  [
    "mailbox_delete",
    "Remove an empty mailbox. Requires confirm equal to the mailbox ID",
    ["mailbox", "confirm"],
  ],
  [
    "user_remove",
    "Revoke a sign-in, transfer ownership and cancel queued mail",
    ["email", "confirm"],
  ],
  ["audit_instance_list", "List this actor’s directory operations and targets", []],
  ["user_list", "List instance members and sign-in addresses", []],
  ["settings_get", "Inspect delivery settings and budgets", []],
  ["domain_add", "Add a receiving domain to the directory", ["name"]],
  [
    "user_add",
    "Add a member sign-in address and optionally give mailbox access",
    ["email", "mailbox", "member_role"],
  ],
  [
    "mailbox_create",
    "Create a mailbox in a configured domain",
    ["address", "name", "member", "member_role"],
  ],
  ["grant_list", "List descendant grants", []],
  ["token_list", "List delegated API token grants", []],
  ["grant_revoke", "Revoke a descendant grant and its children", ["id"]],
  ["token_revoke", "Revoke a delegated token grant and its children", ["id"]],
];
export const directoryCatalog: Entry[] = [
  ...operations.map(([name, description, fields]) => {
    const write = /_(add|create|revoke|delete|remove)$/.test(name);
    return {
      name,
      description,
      fields: [...fields, ...(write ? ["dry_run"] : [])],
      scope: "admin" as const,
      write,
    };
  }),
  {
    name: "egress_destination_add",
    scope: "mail.write",
    description: "Register a forwarding destination for recipient verification",
    fields: ["mailbox", "address", "dry_run"],
    mailbox: true,
    write: true,
  },
  {
    name: "egress_destination_list",
    scope: "mail.read",
    description: "List mailbox forwarding destinations and verification state",
    fields: ["mailbox"],
    mailbox: true,
  },
];
