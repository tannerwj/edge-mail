import type { Bindings } from "../env";
import { claimLabel } from "./conversation-claim";
import { messageSnoozed, visibleInbox } from "./thread-views";

// Find the newest visible member in folder index order. Only summarize the
// conversations on this page, including the extra row used to detect more mail.
export function folderList(
  env: Bindings,
  scope: { sql: string; params: string[] },
  folder: string,
  cursor: string[],
  pageSize: number,
) {
  const inbox = folder === "inbox";
  // A visible candidate rules out a thread snooze for all its siblings.
  // Individual replies may still be snoozed by a rule.
  const visibleSibling = (alias: "m" | "newer") =>
    inbox ? `AND NOT ${messageSnoozed(alias)}` : "";
  const sql = `WITH latest AS MATERIALIZED (
    SELECT m.id,m.mailbox_id,m.sender,m.subject,m.snippet,m.received_at,m.attachment_count,
      m.folder,m.is_read,m.starred,COALESCE(t.thread_id,m.id) AS thread_id
    FROM messages m LEFT JOIN thread_members t ON t.mailbox_id=m.mailbox_id AND t.message_id=m.id
    WHERE ${scope.sql} AND m.folder=?
      ${inbox ? "AND " + visibleInbox : ""}
      ${cursor.length ? "AND (m.received_at,m.id)<(?,?)" : ""}
      AND NOT EXISTS (
        SELECT 1 FROM thread_members sibling INDEXED BY conversation_messages
        CROSS JOIN messages newer ON newer.id=sibling.message_id
        WHERE sibling.mailbox_id=m.mailbox_id AND sibling.thread_id=t.thread_id
          AND newer.folder=m.folder ${visibleSibling("newer")}
          AND (newer.received_at,newer.id)>(m.received_at,m.id)
      )
    ORDER BY m.received_at DESC,m.id DESC LIMIT ${pageSize + 1}
  ), stats AS (
    SELECT l.id,count(m.id) AS n,MIN(m.is_read) AS all_read,MAX(m.starred) AS any_star
    FROM latest l
    CROSS JOIN thread_members t INDEXED BY conversation_messages
      ON t.mailbox_id=l.mailbox_id AND t.thread_id=l.thread_id
    CROSS JOIN messages m ON m.id=t.message_id AND m.folder=l.folder ${visibleSibling("m")}
    GROUP BY l.id
  )
  SELECT ${claimLabel("l")} AS claimed_by,l.id,l.mailbox_id,l.sender,md.recipients,md.cc,
    l.subject,l.snippet,l.received_at,l.attachment_count,l.folder,l.thread_id,
    COALESCE(s.all_read,l.is_read) AS is_read,COALESCE(s.any_star,l.starred) AS starred,
    COALESCE(s.n,1) AS message_count
  FROM latest l LEFT JOIN message_metadata md ON md.message_id=l.id
  LEFT JOIN stats s ON s.id=l.id ORDER BY l.received_at DESC,l.id DESC`;
  return env.DB.prepare(sql).bind(...scope.params, folder, ...cursor);
}
