import type { Bindings } from "../env";
import { mailboxAccess, type User } from "./access";

export async function attention(env: Bindings, user: User) {
  const now = Date.now();
  const select =
    "SELECT m.id,m.mailbox_id,m.subject,m.folder,s.follow_up_at AS stamp FROM thread_state s JOIN messages m ON m.mailbox_id=s.mailbox_id AND m.id=s.thread_id WHERE s.mailbox_id IN (SELECT b.id " +
    mailboxAccess +
    ") AND m.folder NOT IN ('spam','trash') AND ";
  const lists = await env.DB.batch(
    ["s.follow_up_at<=?", "s.if_no_reply=1 AND s.follow_up_at>?"].map((condition) =>
      env.DB.prepare(select + condition + " ORDER BY s.follow_up_at,s.thread_id LIMIT 50").bind(
        user.id,
        now,
      ),
    ),
  );
  return { due: lists[0].results, waiting: lists[1].results };
}
