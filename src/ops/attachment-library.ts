import { originalKey } from "../content-ticket";
import { Problem, type Bindings } from "../env";
import { describeFiles } from "./attachments";
import { mailboxAccess, type User } from "./access";

type Message = {
  id: string;
  mailbox_id: string;
  address: string;
  received_at: string;
  subject: string;
  raw_key: string | null;
};
const pageSize = 6;
const byteBudget = 32 * 1024 * 1024;

async function candidates(env: Bindings, user: User, url: URL) {
  const cursor = url.searchParams.get("before") || null;
  const [date, id] = cursor?.split("|") ?? [];
  if (
    cursor &&
    (cursor.length > 70 ||
      !Number.isFinite(Date.parse(date)) ||
      !/^[0-9A-HJKMNP-TV-Z]{26}$/.test(id ?? ""))
  )
    throw new Problem(400, "Invalid attachment page");
  return (
    await env.DB.prepare(`SELECT m.id,m.mailbox_id,b.address,m.received_at,m.subject,${originalKey} AS raw_key
    FROM messages m JOIN (SELECT b.id,b.address ${mailboxAccess}) b ON m.mailbox_id=b.id
    WHERE m.attachment_count>0 AND m.folder NOT IN ('spam','trash')
      AND (?2 IS NULL OR (m.received_at,m.id)<(?2,?3))
    ORDER BY m.received_at DESC,m.id DESC LIMIT ${pageSize + 1}`)
      .bind(user.id, date ?? null, id ?? null)
      .all<Message>()
  ).results;
}
export async function attachmentLibrary(env: Bindings, user: User, url: URL) {
  const messages = await candidates(env, user, url);
  const files = [];
  let remaining = byteBudget;
  let cursor = 0;
  let unavailable = 0;
  for (const { raw_key, ...message } of messages.slice(0, pageSize)) {
    try {
      if (!raw_key) throw new Problem(503, "Original message unavailable");
      const result = await describeFiles(env, message.mailbox_id, message.id, raw_key, remaining);
      if (!result) break;
      remaining -= result.bytes;
      files.push(...result.entries.map((entry, part) => ({ ...message, ...entry, part })));
    } catch {
      unavailable++;
    }
    cursor++;
  }
  const last = messages[cursor - 1];
  return {
    files,
    unavailable,
    next: last && cursor < messages.length ? last.received_at + "|" + last.id : null,
  };
}
