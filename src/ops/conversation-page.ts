import * as z from "zod/mini";
import { type Bindings, Problem } from "../env";
import { readableMailbox, type User } from "./access";

const pageSize = 100;
const replies = z.array(
  z.object({
    id: z.string(),
    received_at: z.string(),
    is_read: z.number(),
    sender: z.string(),
    sender_name: z.nullable(z.string()),
    snippet: z.string(),
    subject: z.string(),
  }),
);

// Start with the thread index. Scanning the mailbox in date order can visit every
// message before finding out that a small conversation has no more replies.
const scope = `FROM thread_members t INDEXED BY conversation_messages
  CROSS JOIN messages m ON m.mailbox_id=t.mailbox_id AND m.id=t.message_id
  WHERE t.mailbox_id=(${readableMailbox})
    AND t.thread_id=(SELECT thread_id FROM thread_members WHERE mailbox_id=? AND message_id=?)`;
const order = "ORDER BY m.received_at DESC,m.id DESC";

// The reader batches the first page with the rest of the message metadata.
export function conversationQuery(
  env: Bindings,
  user: User,
  box: string,
  id: string,
  before?: string | null,
) {
  const cursor = before ? before.split("~", 2) : [];
  if (before && (!cursor[0] || !cursor[1])) throw new Problem(400, "Invalid conversation cursor");
  const params = [user.id, box, box, id];
  const statement = env.DB.prepare(`SELECT m.id,m.subject,m.snippet,m.sender,
    (SELECT c.name FROM contacts c WHERE c.mailbox_id=m.mailbox_id AND c.address=lower(m.sender)) AS sender_name,
    m.received_at,m.is_read ${scope}
    ${before ? "AND (m.received_at,m.id)<(?,?)" : ""} ${order} LIMIT ${pageSize + 1}`).bind(
    ...params,
    ...cursor,
  );

  async function page(rows: unknown[]) {
    const conversation = replies.parse(rows.slice(0, pageSize));
    const last = conversation.at(-1);
    const next = rows.length > pageSize && last ? last.received_at + "~" + last.id : null;
    let latest = conversation.find((row) => !row.is_read)?.id ?? null;
    if (!latest && !before && next) {
      latest = await env.DB.prepare(`SELECT m.id ${scope} AND m.is_read=0 ${order} LIMIT 1`)
        .bind(...params)
        .first<string>("id");
    }
    return { conversation, conversation_next: next, latest_unread: latest };
  }
  return { statement, page };
}

export async function conversationPage(
  env: Bindings,
  user: User,
  box: string,
  id: string,
  before?: string | null,
) {
  const query = conversationQuery(env, user, box, id, before);
  return query.page((await query.statement.all()).results);
}
