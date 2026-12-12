import * as z from "zod/mini";
import { type Bindings, type Principal, Problem } from "../env";
import { storedProtection } from "../mail-protection";
import { armorEnd, armorStart, pgpNotice } from "../pgp-format";
import { human, readableMailbox, type User } from "./access";
import { conversationQuery } from "./conversation-page";
import { deliverySummary } from "./delivery-summary";
import { listTarget } from "./list-unsubscribe";
import { protectedStatus } from "./protected-mail";
import { threadStateStatement } from "./thread-views";

// D1 batches have one result type for all queries. Check the fields the reader
// consumes and preserve the other projected columns for the client.
const messageRow = z.looseObject({
  id: z.string(),
  body_key: z.string(),
  folder: z.string(),
  sent_html: z.number(),
});
const deliveryRows = z.array(z.looseObject({ raw_key: z.string() }));

const messageSql = `
  SELECT md.recipients,md.cc,m.id,m.sender,m.subject,m.received_at,m.attachment_count,
    m.body_key,m.folder,m.is_read,m.starred,a.reason AS screening,
    EXISTS(SELECT 1 FROM outbox o WHERE o.id=m.id AND o.mailbox_id=m.mailbox_id
      AND json_extract(o.letter,'$.html') IS NOT NULL) AS sent_html,
    EXISTS(SELECT 1 FROM sender_list s WHERE s.scope_id=m.mailbox_id
      AND s.pattern=lower(m.sender) AND s.disposition='block') AS sender_blocked
  FROM messages m LEFT JOIN message_metadata md ON md.message_id=m.id
  LEFT JOIN mail_assessment a ON a.message_id=m.id
  WHERE m.mailbox_id=(${readableMailbox}) AND m.id=?`;

async function readMetadata(env: Bindings, user: User, box: string, id: string) {
  // Every statement in the batch runs, including when the message is inaccessible.
  const params = [user.id, box, id];
  const history = conversationQuery(env, user, box, id);
  const [messages, deliveries, labels, threads, replies] = await env.DB.batch<
    Record<string, unknown>
  >([
    env.DB.prepare(messageSql).bind(...params),
    env.DB.prepare(`SELECT raw_key,id,envelope_to,matched_address,kind,plus_tag,received_at,auth
      FROM deliveries WHERE mailbox_id=(${readableMailbox}) AND message_id=? ORDER BY received_at,id`).bind(
      ...params,
    ),
    env.DB.prepare(`SELECT label FROM message_labels
      WHERE mailbox_id=(${readableMailbox}) AND message_id=? ORDER BY label`).bind(...params),
    threadStateStatement(env, box, id, user.id),
    history.statement,
  ]);
  if (!messages.results.length) throw new Problem(404, "Message unavailable");
  return {
    message: messageRow.parse(messages.results[0]),
    deliveries: deliveryRows.parse(deliveries.results),
    labels: labels.results.map((row) => row.label),
    thread: threads.results[0] ?? null,
    conversation: history.page(replies.results),
  };
}

async function readBody(
  env: Bindings,
  user: User,
  box: string,
  message: z.infer<typeof messageRow>,
  rawKey: string | null,
) {
  const body = await env.MAIL.get(message.body_key);
  if (!body) throw new Problem(503, "Message body unavailable");
  const text = await body.text();
  const metadata = body.customMetadata;
  const [protection, target] = await Promise.all([
    armorStart(text) && armorEnd(text)
      ? "pgp"
      : storedProtection(env, rawKey, metadata?.protection),
    metadata?.list === "no" ? null : listTarget(env, user.id, box, message.id),
  ]);
  return {
    protection,
    unsubscribeHost: target?.host ?? null,
    formatted:
      !!env.CONTENT_ORIGIN && (!!rawKey || !!message.sent_html) && metadata?.formatted !== "no",
    body: protection === "pgp" ? pgpNotice : text,
  };
}

export async function readMessage(env: Bindings, p: Principal, box: string, id: string) {
  const user = human(p);
  const { message, deliveries, labels, thread, conversation } = await readMetadata(
    env,
    user,
    box,
    id,
  );
  const sent = message.folder === "sent";
  const [content, history, protectedMail, deliveryStatus] = await Promise.all([
    readBody(env, user, box, message, deliveries[0]?.raw_key ?? null),
    conversation,
    sent ? protectedStatus(env, user, box, id) : null,
    sent ? deliverySummary(env, box, id) : [],
  ]);
  const { body_key: _bodyKey, sent_html: _sentHtml, ...fields } = message;
  return {
    ...fields,
    ...content,
    ...history,
    protectedMail,
    deliveryStatus,
    thread,
    labels,
    deliveries: deliveries.map(({ raw_key: _, ...delivery }) => delivery),
  };
}
