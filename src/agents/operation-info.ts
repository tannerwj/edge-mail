import type { Entry } from "./catalog";

export function operationFields(op: Entry) {
  return Object.fromEntries(op.fields.map((key) => [key, describeField(op, key)]));
}
function describeField(op: Entry, key: string) {
  if (key === "mailbox") return { type: "string", description: "Mailbox address or ID" };
  if (key === "idempotency_key")
    return { type: "string", description: "Stable key for this send request, 1–160 characters" };
  if (op.name === "message_triage" && key === "field")
    return { type: "string", enum: ["is_read", "starred", "folder", "label", "unlabel"] };
  return {};
}
export function requiredFields(op: Entry) {
  return [
    ...(op.mailbox || ["mailbox_delete", "identity_create"].includes(op.name) ? ["mailbox"] : []),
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
