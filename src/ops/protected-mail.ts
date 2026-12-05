import * as z from "zod/mini";
import { address } from "../address";
import { type Bindings, Problem } from "../env";
import {
  protectedDay,
  protectedDraftBody,
  protectedIdPattern,
  protectedLifetimes,
  protectedLimit,
  protectedSubject,
} from "../protected-format";
import { writable, type User } from "./access";

const hex = (n: number) => z.string().check(z.regex(new RegExp("^[a-f0-9]{" + n + "}$")));
const payload = z.strictObject({
  version: z.literal(1),
  salt: hex(32),
  nonce: hex(24),
  ciphertext: z
    .string()
    .check(z.minLength(34), z.maxLength(protectedLimit * 2 + 32), z.regex(/^(?:[a-f0-9]{2})+$/)),
});
const request = z.strictObject({
  revision: z.number().check(z.int(), z.minimum(1)),
  to: z.string().check(z.maxLength(320)),
  lifetime: z.literal([...protectedLifetimes]),
  payload,
});
const marked = "json_extract(content,'$.protectedId')";
const scope = `id=? AND actor=? AND parent IS NULL AND discarded_until IS NULL AND mailbox_id IN (${writable})`;
export async function saveProtected(
  env: Bindings,
  user: User,
  box: string,
  id: string,
  input: unknown,
) {
  if (!env.CONTENT_ORIGIN) throw new Problem(503, "Public content hostname unavailable");
  const fields = request.safeParse(input);
  if (!fields.success) throw new Problem(400, "Invalid encrypted draft envelope");
  const { revision, lifetime } = fields.data;
  const to = address(fields.data.to).canonical;
  const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
  const content = JSON.stringify({
    to,
    cc: "",
    bcc: "",
    subject: protectedSubject,
    body: protectedDraftBody,
    protectedId: key,
    include_signature: false,
  });
  const envelope = JSON.stringify(fields.data.payload);
  const now = Date.now();
  const args = [id, user.id, user.id, box];
  const [saved] = await env.DB.batch<{ content: string }>([
    env.DB.prepare(`UPDATE drafts SET content=json_patch(?,json_object('from',json_extract(content,'$.from'),'followUpDays',json_extract(content,'$.followUpDays'))),
      revision=revision+1,updated_at=? WHERE ${scope} AND revision=? AND ${marked} IS NULL
      AND COALESCE(json_extract(content,'$.subject'),'')='' AND COALESCE(json_extract(content,'$.body'),'')=''
      AND COALESCE(json_extract(content,'$.cc'),'')='' AND COALESCE(json_extract(content,'$.bcc'),'')=''
      AND COALESCE(json_array_length(json_extract(content,'$.files')),0)=0
      RETURNING id,revision,parent,content`).bind(
      content,
      new Date(now).toISOString(),
      ...args,
      revision,
    ),
    env.DB.prepare(`INSERT INTO protected_mail(id,mailbox_id,actor,payload,lifetime,expires_ms)
      SELECT ?,mailbox_id,actor,?,?,? FROM drafts WHERE ${scope} AND ${marked}=?`).bind(
      key,
      envelope,
      lifetime,
      now + 30 * protectedDay,
      ...args,
      key,
    ),
  ]);
  const row = saved.results[0];
  if (!row) {
    // A lost acknowledgement can be retried with the identical envelope and base revision.
    const current = await env.DB.prepare(`SELECT drafts.id,revision,parent,content FROM drafts
      WHERE ${scope} AND revision=? AND json_extract(content,'$.to')=? AND EXISTS(
      SELECT 1 FROM protected_mail p WHERE p.id=${marked} AND p.payload=? AND p.lifetime=? AND p.expires_ms>?)`)
      .bind(...args, revision + 1, to, envelope, lifetime, now)
      .first();
    if (current) return { ...current, content: JSON.parse(String(current.content)) };
    throw new Problem(409, "Open a current, empty draft before protecting it");
  }
  return { ...row, content: JSON.parse(row.content) };
}
export async function protectedNotice(env: Bindings, key: string, actor: string, box: string) {
  const found = await env.DB.prepare(
    "SELECT 1 FROM protected_mail WHERE id=? AND actor=? AND mailbox_id=? AND outbox_id IS NULL AND expires_ms>?",
  )
    .bind(key, actor, box, Date.now())
    .first();
  if (!found || !env.CONTENT_ORIGIN) throw new Problem(410, "This encrypted draft has expired");
  const link = new URL("/protected", env.CONTENT_ORIGIN);
  link.hash = key;
  return (
    "You received a password-protected message.\n\nOpen the message: " +
    link.href +
    "\n\nAsk the sender for the password through a separate channel."
  );
}
export async function activateProtected(
  env: Bindings,
  key: string,
  actor: string,
  box: string,
  id: string,
) {
  const now = Date.now();
  return env.DB.prepare(`UPDATE protected_mail SET
    expires_ms=CASE WHEN outbox_id IS NULL THEN ?+lifetime*? ELSE expires_ms END,outbox_id=?
    WHERE id=? AND actor=? AND mailbox_id=? AND (outbox_id IS NULL OR outbox_id=?) AND expires_ms>?
    RETURNING id`)
    .bind(now, protectedDay, id, key, actor, box, id, now)
    .first();
}
const authorized = `o.id=? AND o.actor=? AND o.mailbox_id IN (${writable}) AND o.state='sent' AND json_type(letter,'$.protectedId')='text'`;
export async function protectedStatus(env: Bindings, user: User, box: string, id: string) {
  const data =
    await env.DB.prepare(`SELECT p.expires_ms,json_extract(o.letter,'$.protectedRevoked') AS revoked
    FROM outbox o LEFT JOIN protected_mail p ON p.id=json_extract(o.letter,'$.protectedId') AND p.outbox_id=o.id
    WHERE ${authorized}`)
      .bind(id, user.id, user.id, box)
      .first<{ expires_ms: number | null; revoked: number | null }>();
  if (!data) return null;
  return {
    state: data.revoked ? "revoked" : (data.expires_ms || 0) > Date.now() ? "active" : "expired",
    expires: data.expires_ms,
  };
}
export async function revokeProtected(env: Bindings, user: User, box: string, id: string) {
  const args = [id, user.id, user.id, box];
  const [result] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE outbox AS o SET letter=json_set(letter,'$.protectedRevoked',true) WHERE ${authorized} RETURNING id`,
    ).bind(...args),
    env.DB.prepare(
      `DELETE FROM protected_mail WHERE outbox_id=? AND EXISTS(SELECT 1 FROM outbox o WHERE ${authorized})`,
    ).bind(id, ...args),
  ]);
  if (!result.results.length) throw new Problem(404, "Protected sent message unavailable");
  return { state: "revoked" };
}
export async function sweepProtected(env: Bindings) {
  await env.DB.prepare(
    "DELETE FROM protected_mail WHERE id IN (SELECT id FROM protected_mail WHERE expires_ms<=? ORDER BY expires_ms LIMIT 100)",
  )
    .bind(Date.now())
    .run();
}

export async function unlockProtected(env: Bindings, key: unknown) {
  if (typeof key !== "string" || !protectedIdPattern.test(key))
    throw new Problem(404, "This message is unavailable");
  const now = Date.now();
  const window = now - 15 * 60 * 1000;
  const row =
    await env.DB.prepare(`UPDATE protected_mail SET attempts=CASE WHEN window_ms<=? THEN 1 ELSE attempts+1 END,
    window_ms=CASE WHEN window_ms<=? THEN ? ELSE window_ms END
    WHERE id=? AND outbox_id IS NOT NULL AND expires_ms>? AND (window_ms<=? OR attempts<10)
    RETURNING payload,expires_ms`)
      .bind(window, window, now, key, now, window)
      .first<{ payload: string; expires_ms: number }>();
  if (row) return { payload: JSON.parse(row.payload), expires: row.expires_ms };
  const limited = await env.DB.prepare(
    "SELECT 1 FROM protected_mail WHERE id=? AND outbox_id IS NOT NULL AND expires_ms>?",
  )
    .bind(key, now)
    .first();
  if (limited) throw new Problem(429, "Too many attempts. Try again in 15 minutes.");
  throw new Problem(404, "This message is unavailable");
}
