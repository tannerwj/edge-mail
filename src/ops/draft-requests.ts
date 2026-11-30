import { ulid } from "ulid";
import { guard, liveDraftWrite } from "../agents/audit";
import type { Credential } from "../agents/grants";
import { Problem, requireValue, type Bindings } from "../env";
import { writable, type User } from "./access";
import { initialLetter, validateLetter } from "./drafts";

const fields = "id,thread_id,message_id,state,agent,updated";
const scope = "mailbox_id=? AND actor=?";
type RequestRow = {
  id: string;
  thread_id: string;
  message_id: string;
  state: string;
  agent: string | null;
  updated: number;
  has_draft?: number;
};

export function enqueueDraft(
  env: Bindings,
  box: string,
  actor: string,
  message: string,
  predicate = "1",
  args: (string | number)[] = [],
) {
  return env.DB.prepare(
    `INSERT INTO draft_requests(id,mailbox_id,actor,thread_id,message_id,state,updated)
      SELECT ?,t.mailbox_id,?,t.thread_id,t.message_id,'waiting',? FROM thread_members t
      WHERE t.mailbox_id IN (${writable}) AND t.message_id=? AND ${predicate}
        AND EXISTS(SELECT 1 FROM messages m WHERE m.id=t.message_id AND m.folder<>'sent')
      ON CONFLICT(mailbox_id,actor,thread_id) DO UPDATE SET
        id=excluded.id,message_id=excluded.message_id,state='waiting',agent=NULL,
        lease=NULL,lease_until=NULL,updated=excluded.updated
      WHERE draft_requests.message_id<>excluded.message_id
        AND draft_requests.state IN ('ready','skipped','failed')
        AND NOT EXISTS(SELECT 1 FROM drafts WHERE id=draft_requests.id)`,
  ).bind(ulid(), actor, Date.now(), actor, box, message, ...args);
}

export async function viewDraftRequest(env: Bindings, user: User, box: string, thread: string) {
  return env.DB.prepare(
    "SELECT " +
      fields +
      ",EXISTS(SELECT 1 FROM drafts WHERE drafts.id=draft_requests.id) has_draft FROM draft_requests WHERE " +
      scope +
      " AND thread_id=? AND mailbox_id IN (" +
      writable +
      ")",
  )
    .bind(box, user.id, thread, user.id, box)
    .first<RequestRow>();
}

export async function changeDraftRequest(
  env: Bindings,
  user: User,
  box: string,
  thread: string,
  data: Record<string, unknown>,
) {
  if (data.action === "retry") {
    const result = await env.DB.prepare(
      `UPDATE draft_requests SET state='waiting',lease=NULL,lease_until=NULL,agent=NULL,updated=?
       WHERE ${scope} AND thread_id=? AND state IN ('skipped','failed') AND mailbox_id IN (${writable})`,
    )
      .bind(Date.now(), box, user.id, thread, user.id, box)
      .run();
    if (!result.meta.changes) throw new Problem(409, "This request cannot be retried");
  } else if (data.action === "request") {
    await enqueueDraft(env, box, user.id, requireValue(data.message, 26), "t.thread_id=?", [
      thread,
    ]).run();
  } else throw new Problem(400, "Choose request or retry");
  const found = await viewDraftRequest(env, user, box, thread);
  if (!found) throw new Problem(404, "Conversation unavailable for draft requests");
  return found;
}

export async function claimDraftRequest(env: Bindings, c: Credential, box: string, dry: boolean) {
  const now = Date.now();
  const lease = crypto.randomUUID();
  const next = `SELECT id FROM draft_requests WHERE ${scope}
    AND (state='waiting' OR (state='working' AND lease_until<=?))
    ORDER BY updated,id LIMIT 1`;
  if (dry) return env.DB.prepare(next).bind(box, c.user.id, now).first();
  return env.DB.prepare(
    `UPDATE draft_requests SET state='working',lease=?,lease_until=?,updated=? WHERE id=(${next})
     AND mailbox_id IN (${writable}) AND EXISTS(${liveDraftWrite})
     RETURNING ${fields},lease,lease_until`,
  )
    .bind(lease, now + 300000, now, box, c.user.id, now, c.user.id, box, ...guard(c, box))
    .first();
}

export async function finishDraftRequest(
  env: Bindings,
  c: Credential,
  box: string,
  data: Record<string, unknown>,
  dry: boolean,
) {
  const id = requireValue(data.id, 26),
    lease = requireValue(data.lease, 36);
  const outcome = data.outcome;
  if (outcome !== "ready" && outcome !== "skipped" && outcome !== "failed")
    throw new Problem(400, "Choose ready, skipped or failed");
  const where = `WHERE id=? AND ${scope} AND lease=?`;
  const selection = [id, box, c.user.id, lease];
  const row = await env.DB.prepare("SELECT " + fields + ",lease_until FROM draft_requests " + where)
    .bind(...selection)
    .first<RequestRow & { lease_until: number }>();
  if (!row) throw new Problem(409, "Draft request lease is unavailable");
  if (row.state === outcome) return row;
  if (row.state !== "working" || row.lease_until <= Date.now())
    throw new Problem(409, "Draft request lease expired");
  const content =
    outcome === "ready" ? await replyContent(env, box, row.message_id, data.body) : null;
  if (dry) return { state: outcome };
  const now = Date.now();
  const guarded =
    where +
    ` AND state='working' AND lease_until>? AND mailbox_id IN (${writable}) AND EXISTS(${liveDraftWrite})`;
  const params = [...selection, now, c.user.id, box, ...guard(c, box)];
  const update = env.DB.prepare(
    `UPDATE draft_requests SET state=?,updated=?,agent=(SELECT name FROM agent_grants WHERE id=?)
     ${guarded} RETURNING ${fields}`,
  ).bind(outcome, now, c.grant, ...params);
  const statements = [update];
  if (content)
    statements.push(
      env.DB.prepare(
        `INSERT INTO drafts(id,mailbox_id,actor,content,updated_at,parent)
      SELECT id,mailbox_id,actor,?,?,message_id FROM draft_requests ${where}
      AND state='ready' AND changes()=1`,
      ).bind(content, new Date(now).toISOString(), ...selection),
    );
  const [result] = await env.DB.batch<RequestRow>(statements);
  if (result.results[0]) return result.results[0];
  const current = await env.DB.prepare("SELECT " + fields + " FROM draft_requests " + where)
    .bind(...selection)
    .first<RequestRow>();
  if (current?.state !== outcome) throw new Problem(409, "Draft request changed");
  return current;
}

async function replyContent(env: Bindings, box: string, message: string, body: unknown) {
  if (typeof body !== "string" || !body.trim())
    throw new Problem(400, "Write a reply or skip the request");
  return JSON.stringify(
    validateLetter({ ...(await initialLetter(env, box, message, "reply")), body }),
  );
}
