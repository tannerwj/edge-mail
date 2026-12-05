import { Problem, type Bindings } from "../env";
import { formatText } from "../rich-text";
import { writableMailboxes, type User } from "./access";
import { verifyAttachments, type Outgoing } from "./outbox";

export async function editApproval(
  env: Bindings,
  user: User,
  id: string,
  data: Record<string, unknown>,
) {
  const { revision, body, subject } = data;
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    typeof subject !== "string" ||
    !subject.trim() ||
    subject.length > 4096 ||
    /[\r\n\0]/.test(subject) ||
    typeof body !== "string" ||
    !body.trim() ||
    body.length > 130000
  )
    throw new Problem(400, "Provide the reviewed revision, subject and message");
  const where =
    "id=? AND actor=? AND state='held' AND attempts=0 AND mailbox_id IN (" +
    writableMailboxes +
    ") AND EXISTS(SELECT 1 FROM agent_reviews r WHERE r.id=outbox.id AND r.kind='send' AND r.state='pending' AND r.actor=outbox.actor)";
  const args = [id, user.id, user.id];
  const row = await env.DB.prepare(
    "SELECT letter,mailbox_id,from_addr,reply_addr FROM outbox WHERE " + where,
  )
    .bind(...args)
    .first<{ letter: string; mailbox_id: string; from_addr: string; reply_addr: string }>();
  const original = row?.letter;
  if (!row || !original) throw new Problem(404, "Held send unavailable");
  const letter: Outgoing & { reviewRevision?: number } = JSON.parse(original);
  if (letter.pgp || letter.protectedId)
    throw new Problem(400, "Encrypted messages cannot be edited");
  if ((letter.reviewRevision ?? 1) !== revision)
    throw new Problem(409, "The message changed. Reopen the request.");
  if (body !== letter.body) letter.html = formatText(body, false, letter.files || []).html;
  letter.body = body;
  letter.subject = subject;
  letter.reviewRevision = revision + 1;
  await verifyAttachments(env, row.mailbox_id, id, row.from_addr, row.reply_addr, letter);
  const changed = await env.DB.prepare(
    "UPDATE outbox SET letter=? WHERE " + where + " AND letter=? RETURNING id",
  )
    .bind(JSON.stringify(letter), ...args, original)
    .first();
  if (!changed) throw new Problem(409, "The message changed. Reopen the request.");
  return { revision: letter.reviewRevision };
}
