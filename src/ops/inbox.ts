import { type Bindings, type Principal, Problem } from "../env";
import { human, mailboxAccess, readableMailbox } from "./access";
import { claimLabel } from "./conversation-claim";
import { deliveryIssues } from "./delivery-summary";
import { filterMessages } from "./filter";
import { folderList } from "./folder-list";

type Mailbox = string | { domain: string };
const pageSize = 50;
const indexedFolders = new Set(["inbox", "archive", "spam", "trash", "sent"]);

function mailboxScope(user: string, mailbox: Mailbox) {
  // Equality lets SQLite read a single mailbox in folder index order and stop at LIMIT.
  if (typeof mailbox === "string")
    return { sql: `m.mailbox_id = (${readableMailbox})`, params: [user, mailbox] };
  const domain = mailbox.domain;
  return {
    sql: `m.mailbox_id IN (SELECT b.id ${mailboxAccess}${domain ? " AND b.domain_id=?" : ""})`,
    params: domain ? [user, domain] : [user],
  };
}

// Rank all matching siblings before applying the cursor. Otherwise an older reply
// can bring a conversation back on a subsequent page.
const groupedHits = `
  SELECT id,mailbox_id,thread_id,received_at,all_read AS is_read,any_star AS starred,message_count
  FROM (
    SELECT hits.*,ROW_NUMBER() OVER thread AS position,
      MIN(is_read) OVER thread AS all_read,MAX(starred) OVER thread AS any_star,
      COUNT(*) OVER thread AS message_count
    FROM hits
    WINDOW thread AS (PARTITION BY mailbox_id,thread_id ORDER BY received_at DESC,id DESC
      ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
  ) WHERE position=1`;

function listStatement(env: Bindings, user: string, mailbox: Mailbox, search: URLSearchParams) {
  const scope = mailboxScope(user, mailbox);
  const before = search.get("before");
  const cursor = before ? before.split("~", 2) : [];
  if (before && (!cursor[0] || !cursor[1])) throw new Problem(400, "Invalid page cursor");
  const grouped = search.get("group") === "thread";
  const folder = search.get("folder") || "inbox";
  if (grouped && !search.get("q") && indexedFolders.has(folder))
    return folderList(env, scope, folder, cursor, pageSize);

  const filter = filterMessages(search);
  // A positive FTS term supplies candidate rowids. Use those primary keys
  // instead of walking a secondary mailbox index for every message.
  const byRowId = filter.hasTextMatch ? "NOT INDEXED" : "";
  // Keep snippets and recipient lists out of the window sort. Only the page needs them.
  return env.DB.prepare(`WITH hits AS (
    SELECT m.id,m.mailbox_id,COALESCE(t.thread_id,m.id) AS thread_id,m.received_at,m.is_read,m.starred
    FROM messages m ${byRowId}
    LEFT JOIN message_metadata md ON md.message_id=m.id
    LEFT JOIN thread_members t ON t.mailbox_id=m.mailbox_id AND t.message_id=m.id
    WHERE ${scope.sql} AND ${filter.sql}
  ), visible AS (
    ${grouped ? groupedHits : "SELECT hits.*,1 AS message_count FROM hits"}
  ), page AS MATERIALIZED (
    SELECT * FROM visible ${before ? "WHERE (received_at,id)<(?,?)" : ""}
    ORDER BY received_at DESC,id DESC LIMIT ${pageSize + 1}
  )
  SELECT p.*,m.sender,md.recipients,md.cc,m.subject,m.snippet,m.attachment_count,m.folder,
    ${claimLabel("p")} AS claimed_by
  FROM page p JOIN messages m ON m.id=p.id LEFT JOIN message_metadata md ON md.message_id=p.id
  ORDER BY p.received_at DESC,p.id DESC`).bind(...scope.params, ...filter.params, ...cursor);
}

export async function inbox(
  env: Bindings,
  p: Principal,
  mailbox: Mailbox,
  search: URLSearchParams,
) {
  const user = human(p).id;
  if (
    typeof mailbox === "string" &&
    !(await env.DB.prepare(readableMailbox).bind(user, mailbox).first())
  )
    throw new Problem(404, "Mailbox unavailable");

  const rows = await listStatement(env, user, mailbox, search).all<{
    id: string;
    received_at: string;
    folder: string;
  }>();
  const messages = rows.results.slice(0, pageSize);
  const last = messages.at(-1);
  return {
    messages: await deliveryIssues(env, messages),
    next: rows.results.length > pageSize && last ? last.received_at + "~" + last.id : null,
  };
}
