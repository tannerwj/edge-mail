import { checkExternalRecipients } from "./recipient-check";
import { writable } from "../ops/access";
import { sendDecision } from "./policies";
import { referencedFiles } from "./uploads";
import { ulid } from "ulid";
import { type Bindings, Problem, requireValue } from "../env";
import { type Credential, digest } from "./grants";
import { validateLetter, initialLetter, saveDraft, drafts } from "../ops/drafts";
import { dispatchTime, submitDraft, prepareLetter, outbox, deliveryIdentity } from "../ops/outbox";
import { ruleChange, ruleDetail } from "../ops/rules";
type Args = Record<string, unknown>;
function idempotency(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.length > 160)
    throw new Problem(400, "Provide an idempotency_key of 1–160 characters");
  return value;
}
const blank = { to: "", cc: "", bcc: "", body: "", subject: "" };
function requireBrowserEncryption(value: unknown) {
  if (value === true)
    throw new Problem(
      422,
      "Use the browser’s OpenPGP or password-protected composer to send encrypted mail.",
    );
}
const recipientLine = (v: unknown) =>
  Array.isArray(v) && v.every((s) => typeof s === "string") ? v.join(", ") : v;
async function content(env: Bindings, box: string, op: string, a: Args) {
  const mode =
    op === "mail_reply"
      ? a.reply_all === true
        ? "reply-all"
        : "reply"
      : op === "mail_forward"
        ? "forward"
        : null;
  const parent = mode ? requireValue(a.message, 26) : null;
  const base = parent ? await initialLetter(env, box, parent, mode) : blank;
  const line = (name: "to" | "cc" | "bcc") =>
    a[name] === undefined ? base[name] : recipientLine(a[name]);
  const body =
    mode === "forward"
      ? (typeof a.body === "string" ? a.body : "") + base.body
      : (a.body ?? base.body);
  return {
    parent,
    mode,
    letter: validateLetter({
      to: line("to"),
      cc: line("cc"),
      bcc: line("bcc"),
      subject: a.subject ?? base.subject,
      body,
      files: a.files,
      from: a.from,
      rich: a.rich,
      include_signature: a.include_signature,
    }),
  };
}
async function reserve(
  env: Bindings,
  c: Credential,
  box: string,
  job: { key: unknown; intent: string; draft?: string },
) {
  const key = idempotency(job.key);
  const id = job.draft || ulid();
  await env.DB.prepare(
    "INSERT INTO agent_requests SELECT ?,?,?,?,? WHERE EXISTS(" +
      writable +
      ") ON CONFLICT DO NOTHING",
  )
    .bind(c.grant, box, key, job.intent, id, c.user.id, box)
    .run();
  const row = await env.DB.prepare(
    "SELECT digest,draft_id FROM agent_requests WHERE grant_id=? AND mailbox_id=? AND request_key=?",
  )
    .bind(c.grant, box, key)
    .first<{ digest: string; draft_id: string }>();
  if (!row) throw new Problem(403, "Mailbox editor required");
  if (row.digest !== job.intent)
    throw new Problem(409, "Idempotency key already used for a different request");
  return row.draft_id;
}
async function updateDraft(env: Bindings, c: Credential, box: string, a: Args, dry: boolean) {
  const agent = { credential: c, op: "draft_update" };
  const current = await drafts(env, c.user, box, requireValue(a.id, 26));
  if (!("revision" in current) || current.revision !== a.revision)
    throw new Problem(409, "Reopen the current draft before saving");
  if (!a.content || typeof a.content !== "object" || Array.isArray(a.content))
    throw new Problem(400, "Provide draft content fields to change");
  const letter = validateLetter({ ...current.content, ...a.content });
  if (dry) return { would_update: a.id };
  return saveDraft(
    env,
    c.user,
    box,
    requireValue(a.id, 26),
    {
      revision: a.revision,
      content: letter,
    },
    agent,
  );
}
async function sendExistingDraft(env: Bindings, c: Credential, box: string, a: Args, dry: boolean) {
  requireBrowserEncryption(a.require_encryption);
  const op = "draft_send",
    key = idempotency(a.idempotency_key),
    agent = { credential: c, op };
  const id = requireValue(a.id, 26);
  if (!dry)
    await reserve(env, c, box, {
      key,
      intent: digest(JSON.stringify([op, id, a.revision, a.scheduledFor])),
      draft: id,
    });
  return submitDraft(env, c.user, box, id, { ...a, dry_run: dry }, agent);
}
async function createAgentDraft(env: Bindings, c: Credential, box: string, a: Args, dry: boolean) {
  const op = "draft_create";
  const agent = { credential: c, op };
  const intent = await content(env, box, a.message === undefined ? "mail_send" : "mail_reply", a);
  const { letter, parent, mode } = intent;
  if (dry) return { would_create: true };
  const id =
    a.idempotency_key === undefined
      ? ulid()
      : await reserve(env, c, box, {
          key: a.idempotency_key,
          intent: digest(JSON.stringify([op, intent])),
        });
  return saveDraft(env, c.user, box, undefined, { id, content: letter, parent, mode }, agent);
}

async function planSend(env: Bindings, box: string, op: string, a: Args) {
  requireBrowserEncryption(a.require_encryption);
  const planned = await content(env, box, op, a);
  const { letter: outgoing, units } = prepareLetter(JSON.stringify(planned.letter));
  const recipients = [...outgoing.to, ...outgoing.cc, ...outgoing.bcc];
  return { planned, outgoing, recipients, units };
}
async function sendWarnings(
  env: Bindings,
  box: string,
  plan: Awaited<ReturnType<typeof planSend>>,
  includeSignature: unknown,
) {
  const mailbox = await env.DB.prepare("SELECT address FROM mailboxes WHERE id=?")
    .bind(box)
    .first<string>("address");
  if (!mailbox) throw new Problem(404, "Mailbox unavailable");
  const identity = await deliveryIdentity(env, box, mailbox, plan.outgoing);
  const unchecked_domains =
    identity.mode === "cloudflare" ? await checkExternalRecipients(env, plan.recipients) : [];
  const signature_warning =
    includeSignature === true && !identity.signature
      ? "No signature is configured for the selected sending identity."
      : undefined;
  return { protection: "none", signature_warning, unchecked_domains };
}
export async function writeMail(
  env: Bindings,
  c: Credential,
  box: string,
  op: string,
  a: Args,
  dry: boolean,
) {
  if (!(await env.DB.prepare(writable).bind(c.user.id, box).first()))
    throw new Problem(403, "Mailbox editor required");
  const agent = { credential: c, op };
  if (op === "draft_update") {
    return updateDraft(env, c, box, a, dry);
  }
  if (op === "draft_create") return createAgentDraft(env, c, box, a, dry);
  if (op === "draft_send") return sendExistingDraft(env, c, box, a, dry);
  const key = idempotency(a.idempotency_key);
  const plan = await planSend(env, box, op, a);
  const { planned, recipients, units } = plan;
  if (dry) {
    const when = dispatchTime(Date.now(), a);
    if (a.attachments !== undefined) await referencedFiles(env, c, box, null, a.attachments);
    const hold = await sendDecision(env, c.grant, box, recipients);
    return {
      would_send: !hold,
      would_hold: !!hold,
      units,
      due_ms: when,
      ...(await sendWarnings(env, box, plan, a.include_signature)),
    };
  }
  const id = await reserve(env, c, box, {
    key,
    intent: digest(
      JSON.stringify([
        op,
        planned,
        a.scheduledFor ?? null,
        ...(a.attachments === undefined ? [] : [a.attachments]),
      ]),
    ),
  });
  const prior = await env.DB.prepare("SELECT 1 FROM outbox WHERE id=? AND actor=? AND mailbox_id=?")
    .bind(id, c.user.id, box)
    .first();
  if (prior) return outbox(env, c.user, box, id);
  const warnings = await sendWarnings(env, box, plan, a.include_signature);
  await sendDecision(env, c.grant, box, recipients);
  if (a.attachments !== undefined)
    planned.letter.files = await referencedFiles(env, c, box, id, a.attachments);
  await saveDraft(env, c.user, box, undefined, {
    id,
    content: planned.letter,
    parent: planned.parent,
    mode: planned.mode,
  });
  try {
    return {
      ...(await submitDraft(env, c.user, box, id, { ...a, revision: 1 }, agent)),
      ...warnings,
    };
  } catch (error) {
    await env.DB.prepare(
      "DELETE FROM drafts WHERE id=? AND actor=? AND mailbox_id=? AND revision=1 AND NOT EXISTS(SELECT 1 FROM outbox WHERE id=?)",
    )
      .bind(id, c.user.id, box, id)
      .run();
    throw error;
  }
}
export async function agentRule(
  env: Bindings,
  c: Credential,
  box: string,
  op: string,
  a: Args,
  dry: boolean,
) {
  const id = a.id === undefined ? undefined : requireValue(a.id, 26);
  if (op === "rule_history") return ruleDetail(env, c.user, box, requireValue(id, 26));
  if (a.action === "apply_existing")
    throw new Problem(400, "Apply changes to a selected batch with message_triage");
  const edit = {
    document: a.document,
    revision: a.revision ?? 0,
    scope: "mailbox",
    dry_run: dry || op === "rule_test",
    ...(["rule_delete", "rule_disable"].includes(op) ? { enabled: false } : {}),
  };
  return ruleChange(env, c.user, box, id, edit, {
    credential: c,
    operation: op === "rule_delete" ? "rule_disable" : op,
  });
}
