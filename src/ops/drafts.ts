import { followUpDays } from "../follow-up-days";
import { protectedDraftBody, protectedIdPattern, protectedSubject } from "../protected-format";
import { pgpSubject, validArmor } from "../pgp-format";
import { ulid } from "ulid";
import { guard, liveDraftWrite } from "../agents/audit";
import type { Credential } from "../agents/grants";
import { fileSchema, type DraftFile } from "./compose-files";
import * as z from "zod/mini";
import { Problem, type Bindings, type Principal } from "../env";
import { defaultSender, captureMode, mailboxIdentities } from "./identities";
import { safeOutgoingFormat } from "../outgoing-format";
import { formatText } from "../rich-text";
import { human, writable } from "./access";

export type Letter = {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  files?: DraftFile[];
  from?: string;
  include_signature?: boolean;
  followUpDays?: number;
  rich?: boolean;
  pgp?: boolean;
  protectedId?: string;
  format?: string;
};
const blank: Letter = { to: "", cc: "", bcc: "", subject: "", body: "" };
const header = z.string().check(z.maxLength(4096), z.regex(/^[^\r\n\0]*$/));
const letterSchema = z.object({
  to: header,
  cc: header,
  bcc: header,
  subject: header,
  from: z.optional(header),
  include_signature: z.optional(z.boolean()),
  followUpDays: z.optional(followUpDays),
  rich: z.optional(z.boolean()),
  pgp: z.optional(z.boolean()),
  protectedId: z.optional(z.string().check(z.regex(protectedIdPattern))),
  format: z.optional(z.string().check(z.maxLength(180000))),
  files: z.optional(z.array(fileSchema).check(z.maxLength(32))),
  body: z.string().check(z.maxLength(130000)),
});
function validateProtectedDraft(letter: Letter) {
  if (
    letter.protectedId &&
    (letter.pgp ||
      letter.subject !== protectedSubject ||
      letter.body !== protectedDraftBody ||
      !letter.to ||
      letter.to.includes(",") ||
      letter.cc ||
      letter.bcc ||
      letter.files?.length ||
      letter.format ||
      letter.rich ||
      letter.include_signature !== false)
  )
    throw new Problem(400, "Invalid password-protected draft");
}
function editableLetter(value: unknown) {
  const letter = validateLetter(value);
  if (letter.protectedId) throw new Problem(400, "Use Protect with a password");
  return letter;
}
export function validateLetter(value: unknown): Letter {
  const parsed = letterSchema.safeParse(value);
  if (!parsed.success) throw new Problem(400, "Invalid draft field");
  const letter = parsed.data;
  if (
    letter.pgp &&
    (letter.subject !== pgpSubject ||
      !validArmor(letter.body) ||
      letter.format ||
      letter.rich ||
      letter.files?.length ||
      letter.cc ||
      letter.bcc ||
      !letter.to ||
      letter.to.includes(",") ||
      letter.include_signature !== false)
  )
    throw new Problem(400, "Encrypted drafts require one recipient and an OpenPGP message");

  validateProtectedDraft(letter);

  return letter.format
    ? { ...letter, rich: false, format: safeOutgoingFormat(letter.format) }
    : letter;
}
function draftId(value: unknown) {
  if (typeof value !== "string" || !/^[0-9A-HJKMNP-TV-Z]{26}$/.test(value))
    throw new Problem(400, "Invalid draft ID");
  return value;
}
type Row = {
  id: string;
  content: string;
  revision: number;
  parent: string | null;
  updated_at: string;
};
const scoped = ` FROM drafts WHERE discarded_until IS NULL AND actor=? AND mailbox_id IN (${writable})`;
const who = (p: Principal, box: string) => [human(p).id, human(p).id, box];
export async function drafts(
  env: Bindings,
  p: Principal,
  box: string,
  id?: string,
  thread?: string,
) {
  const select = "SELECT id,revision,parent,updated_at,";
  if (id) {
    const row = await env.DB.prepare(select + "content" + scoped + " AND id=?")
      .bind(...who(p, box), draftId(id))
      .first<Row>();
    if (!row) throw new Problem(404, "Draft unavailable");
    return { ...row, content: validateLetter(JSON.parse(row.content)) };
  }
  const membership = thread
    ? " AND parent IN (SELECT message_id FROM thread_members WHERE mailbox_id=? AND thread_id=?)"
    : "";
  const rows = await env.DB.prepare(
    select +
      "json_extract(content,'$.subject') AS subject, coalesce(json_extract(content,'$.to'),'') AS recipient" +
      scoped +
      membership +
      " ORDER BY updated_at DESC,id DESC LIMIT 100",
  )
    .bind(...who(p, box), ...(thread ? [box, draftId(thread)] : []))
    .all();
  return { drafts: rows.results };
}

export async function reviewDraft(env: Bindings, user: Principal, box: string, id: string) {
  const draft = await drafts(env, user, box, id);
  if (!("content" in draft)) throw new Problem(404, "Draft unavailable");
  const { body, rich, files } = draft.content;
  return {
    revision: draft.revision,
    sender: draft.content.from || (await mailboxIdentities(env, human(user), box))[0]?.from || "",
    content: { ...draft.content, body: rich ? formatText(body, true, files ?? []).text : body },
  };
}

export async function threadDrafts(env: Bindings, p: Principal, box: string, thread: string) {
  const rows = await env.DB.prepare(
    "SELECT id,content,(SELECT address FROM mailboxes WHERE id=drafts.mailbox_id) address,(SELECT agent FROM draft_requests WHERE id=drafts.id AND actor=drafts.actor) agent" +
      scoped +
      " AND parent IN (SELECT message_id FROM thread_members WHERE mailbox_id=? AND thread_id=?) ORDER BY updated_at DESC,id DESC LIMIT 20",
  )
    .bind(...who(p, box), box, draftId(thread))
    .all<Pick<Row, "id" | "content"> & { address: string; agent: string | null }>();
  return rows.results.map((row) => {
    const { subject, to, cc, bcc, from, body, rich } = validateLetter(JSON.parse(row.content));
    const text = rich ? formatText(body.slice(0, 8192), true, []).text : body;
    return {
      id: row.id,
      subject,
      recipient: to,
      agent: row.agent,
      cc,
      bcc,
      sender: from || (captureMode(env) ? row.address : defaultSender(env, row.address) || ""),
      preview: text.trim().slice(0, 280),
    };
  });
}
export async function initialLetter(
  env: Bindings,
  box: string,
  parent: string,
  mode: unknown,
): Promise<Letter> {
  const row =
    await env.DB.prepare(`SELECT m.sender,m.subject,m.body_key,m.folder,md.recipients,md.cc,h.reply_to FROM messages m LEFT JOIN reply_headers h ON h.message_id=m.id
    LEFT JOIN message_metadata md ON md.message_id=m.id WHERE m.mailbox_id=? AND m.id=?`)
      .bind(box, parent)
      .first<{
        folder: string;
        reply_to: string;
        sender: string;
        subject: string;
        body_key: string;
        recipients: string;
        cc: string;
      }>();
  if (!row) throw new Problem(404, "Original message unavailable");
  if (mode !== "reply" && mode !== "reply-all" && mode !== "forward")
    throw new Problem(400, "Invalid draft mode");
  if (mode === "forward") {
    const obj = await env.MAIL.get(row.body_key);
    if (!obj) throw new Problem(503, "Original message body unavailable");
    return {
      ...blank,
      subject: "Fwd: " + row.subject,
      body:
        "\n\n---------- Forwarded message ----------\nFrom: " +
        row.sender +
        "\nSubject: " +
        row.subject +
        "\n\n" +
        (await obj.text()).slice(0, 120000),
    };
  }
  const aliases = await env.DB.prepare("SELECT canonical FROM addresses WHERE mailbox_id=?")
    .bind(box)
    .all<{ canonical: string }>();
  const omit = new Set(aliases.results.map((r) => r.canonical));
  const recipients = (line: string) =>
    line
      .split("\n")
      .filter((v) => {
        const key = v.toLowerCase();
        if (!v || omit.has(key)) return false;
        omit.add(key);
        return true;
      })
      .join(", ");
  const to =
    row.folder === "sent"
      ? recipients(row.recipients || "")
      : recipients(row.reply_to || "") ||
        recipients(row.sender) ||
        (row.reply_to || row.sender).split("\n")[0];
  const cc =
    mode === "reply-all" ? recipients([row.recipients, row.cc].filter(Boolean).join("\n")) : "";
  return {
    ...blank,
    to,
    cc,
    subject: /^re:/i.test(row.subject) ? row.subject : "Re: " + row.subject,
  };
}
type DraftGrant = { credential: Credential; op: string };
function grantScope(agent?: DraftGrant) {
  return agent ? " AND EXISTS(" + liveDraftWrite + ")" : "";
}
async function writeDraft(
  env: Bindings,
  stmt: D1PreparedStatement,
  box: string,
  agent?: DraftGrant,
) {
  const audit = agent
    ? [
        env.DB.prepare("INSERT INTO agent_audit SELECT ?,?,?,?,?,?,1 WHERE changes()=1").bind(
          ulid(),
          agent.credential.grant,
          agent.credential.user.id,
          box,
          agent.op,
          Date.now(),
        ),
      ]
    : [];
  const [result] = await env.DB.batch<Row>([stmt, ...audit]);
  return result.results[0];
}
export async function saveDraft(
  env: Bindings,
  p: Principal,
  box: string,
  id: string | undefined,
  input: Record<string, unknown>,
  agent?: DraftGrant,
) {
  const actor = human(p).id,
    key = draftId(id || input.id);
  if (!(await env.DB.prepare(writable).bind(actor, box).first()))
    throw new Problem(403, "Mailbox editor required");
  if (!id) {
    const parent = input.parent ? draftId(input.parent) : null,
      base = parent ? await initialLetter(env, box, parent, input.mode) : blank,
      content = input.content ? editableLetter(input.content) : base;
    const create = env.DB.prepare(
      `INSERT INTO drafts(id,mailbox_id,actor,content,updated_at,parent) SELECT ?,b.id,?,?,?,? FROM (${writable}) b WHERE NOT EXISTS(SELECT 1 FROM outbox WHERE id=?) ${grantScope(agent)} ON CONFLICT DO NOTHING`,
    ).bind(
      key,
      actor,
      JSON.stringify(content),
      new Date().toISOString(),
      input.mode === "forward" ? null : parent,
      actor,
      box,
      key,
      ...(agent ? guard(agent.credential, box) : []),
    );
    await writeDraft(env, create, box, agent);
    return drafts(env, p, box, key);
  }
  return updateDraft(env, p, box, key, input, agent);
}
async function updateDraft(
  env: Bindings,
  p: Principal,
  box: string,
  key: string,
  input: Record<string, unknown>,
  agent?: DraftGrant,
) {
  const revision = input.revision;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1)
    throw new Problem(400, "Missing draft revision");
  if (!agent && input.content === undefined && input.followUpDays !== undefined)
    return updateProtectedReminder(env, p, box, key, revision, input.followUpDays);
  const content = JSON.stringify(editableLetter(input.content));
  const update = env.DB.prepare(
    "UPDATE drafts SET content=?,revision=revision+1,updated_at=? WHERE id IN (SELECT id" +
      scoped +
      " AND id=? AND revision=? AND json_type(content,'$.protectedId') IS NULL)" +
      grantScope(agent) +
      " RETURNING id,revision,updated_at,parent,content",
  ).bind(
    content,
    new Date().toISOString(),
    ...who(p, box),
    key,
    revision,
    ...(agent ? guard(agent.credential, box) : []),
  );
  const result = await writeDraft(env, update, box, agent);
  if (result) return { ...result, content: validateLetter(JSON.parse(result.content)) };
  const current = await env.DB.prepare(
    "SELECT id,revision,updated_at,parent,content" + scoped + " AND id=?",
  )
    .bind(...who(p, box), key)
    .first<Row>();
  if (!current) throw new Problem(404, "Draft unavailable");
  if (current.content !== content)
    throw new Problem(409, "Draft changed in another session. Reopen it before saving.");
  return { ...current, content: validateLetter(JSON.parse(current.content)) };
}

async function updateProtectedReminder(
  env: Bindings,
  p: Principal,
  box: string,
  key: string,
  revision: number,
  value: unknown,
) {
  const days = followUpDays.safeParse(value);
  if (!days.success) throw new Problem(400, "Choose a follow-up time");
  const row = await env.DB.prepare(
    "UPDATE drafts SET content=json_set(content,'$.followUpDays',CAST(? AS INTEGER)),revision=revision+1,updated_at=? WHERE id IN (SELECT id" +
      scoped +
      " AND id=? AND revision=? AND json_type(content,'$.protectedId')='text') RETURNING id,revision,updated_at,parent,content",
  )
    .bind(days.data, new Date().toISOString(), ...who(p, box), key, revision)
    .first<Row>();
  if (row) return { ...row, content: validateLetter(JSON.parse(row.content)) };
  const current = await drafts(env, p, box, key);
  if (
    "content" in current &&
    current.content.protectedId &&
    current.content.followUpDays === days.data
  )
    return current;
  throw new Problem(409, "Draft changed in another session. Reopen it before saving.");
}
