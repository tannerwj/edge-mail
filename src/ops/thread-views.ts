import { readableMailbox } from "./access";
import { claimLabel } from "./conversation-claim";
import type { Bindings } from "../env";

const threadSnoozed = `EXISTS(SELECT 1 FROM thread_state s
  WHERE s.mailbox_id=m.mailbox_id AND s.thread_id=t.thread_id AND s.snoozed_until>unixepoch()*1000)`;
export const messageSnoozed = (alias: "m" | "newer") =>
  `EXISTS(SELECT 1 FROM message_wakes w WHERE w.message_id=${alias}.id AND w.until>unixepoch()*1000)`;
export const visibleInbox = `NOT ${threadSnoozed} AND NOT ${messageSnoozed("m")}`;
export const snoozedMail = `${threadSnoozed} OR ${messageSnoozed("m")}`;
export const followUpMail = `EXISTS(SELECT 1 FROM thread_state s WHERE s.mailbox_id=m.mailbox_id AND s.thread_id=t.thread_id AND s.follow_up_at IS NOT NULL)`;

export function threadStateStatement(env: Bindings, box: string, id: string, actor: string) {
  return env.DB.prepare(`
    SELECT ${claimLabel("t")} AS claimed_by,
      EXISTS(SELECT 1 FROM conversation_claims c
        WHERE c.mailbox_id=t.mailbox_id AND c.thread_id=t.thread_id AND c.actor=?) AS mine,
      EXISTS(SELECT 1 FROM mailbox_members mm JOIN mailboxes b ON b.id=mm.mailbox_id
        WHERE mm.mailbox_id=t.mailbox_id AND mm.user_id!=b.created_by) AS shared,
      t.thread_id,s.muted,s.snoozed_until,s.follow_up_at,s.if_no_reply,s.follow_ready
    FROM thread_members t LEFT JOIN thread_state s ON s.mailbox_id=t.mailbox_id AND s.thread_id=t.thread_id
    WHERE t.mailbox_id=(${readableMailbox}) AND t.message_id=?`).bind(actor, actor, box, id);
}
