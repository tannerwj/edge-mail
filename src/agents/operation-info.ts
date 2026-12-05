import type { Entry } from "./catalog";

const clientFields: Record<string, Record<string, unknown>> = {
  q: { type: "string", description: "Mail search expression" },
  id: { type: "string", description: "Resource identifier" },
  offset: { type: "integer", minimum: 0 },
  cursor: { type: "string", description: "Continuation returned by a prior page" },
  body: { type: "string" },
  subject: { type: "string" },
  from: { type: "string" },
  message: { type: "string" },
  dry_run: { type: "boolean" },
  reply_all: { type: "boolean" },
};
export function operationFields(op: Entry) {
  return Object.fromEntries(op.fields.map((key) => [key, describeField(op, key)]));
}
function describeField(op: Entry, key: string) {
  if (key === "mailbox") return { type: "string", description: "Mailbox address or ID" };
  if (key === "idempotency_key")
    return { type: "string", description: "Stable key for this send request, 1–160 characters" };
  if (op.name === "message_triage" && key === "field")
    return { type: "string", enum: ["is_read", "starred", "folder", "label", "unlabel"] };
  if (op.name === "draft_create" && ["to", "cc", "bcc"].includes(key))
    return { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] };
  return ["thread_search", "message_get", "outbox_get", "draft_create"].includes(op.name)
    ? clientFields[key] || {}
    : {};
}
export function requiredFields(op: Entry) {
  return [
    ...(op.mailbox || ["mailbox_delete", "identity_create"].includes(op.name) ? ["mailbox"] : []),
    ...(["message_get", "outbox_get"].includes(op.name) ? ["id"] : []),
    ...(op.name.startsWith("mail_") || op.name === "draft_send" ? ["idempotency_key"] : []),
  ];
}
export function operationSignature(op: Entry) {
  return (
    "mail." +
    op.name +
    "({" +
    op.fields
      .map((key) =>
        key === "mailbox"
          ? "mailbox: addressOrId"
          : key === "idempotency_key" && requiredFields(op).includes(key)
            ? "idempotency_key: required"
            : key,
      )
      .join(", ") +
    "})"
  );
}
