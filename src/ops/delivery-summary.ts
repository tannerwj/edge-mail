import type { Bindings } from "../env";

// Only summarize recipients visible in the shared Sent copy. A later complaint survives delivery.
export const ranked = (scope: string, privateRecipients = false) => `WITH visible AS (
  SELECT o.id,e.recipient,e.kind,e.at,e.event_id,e.smtp_code,e.reason,e.provider FROM outbox o JOIN delivery_event_details e ON
 (e.provider='local' AND e.provider_id=o.id OR e.provider=o.provider AND
  e.domain=substr(o.from_addr,instr(o.from_addr,'@')+1) AND e.provider_id=trim(o.provider_id,'<>'))
  WHERE ${scope} AND e.recipient IN
    (SELECT lower(value) FROM json_each(o.letter,'$.to') UNION SELECT lower(value) FROM json_each(o.letter,'$.cc') ${privateRecipients ? "UNION SELECT lower(value) FROM json_each(o.letter,'$.bcc')" : ""})
), ranked AS (
  SELECT *,row_number() OVER (PARTITION BY id,recipient,(kind='complained')
    ORDER BY (kind<>'deferred') DESC,at DESC,event_id DESC) AS n FROM visible
)`;

export async function deliverySummary(env: Bindings, box: string, message: string) {
  const query =
    ranked("o.id=? AND o.mailbox_id=?") +
    " SELECT kind,count(*) AS recipients FROM ranked WHERE n=1 GROUP BY kind ORDER BY kind";
  return (
    await env.DB.prepare(query).bind(message, box).all<{ kind: string; recipients: number }>()
  ).results;
}

export async function deliveryIssues<T extends { id: string; folder: string }>(
  env: Bindings,
  messages: T[],
) {
  const sent = messages.filter((m) => m.folder === "sent").map((m) => m.id);
  if (!sent.length) return messages;
  const rows = await env.DB.prepare(
    ranked("o.id IN (SELECT value FROM json_each(?))") +
      ` SELECT id,max(kind='complained') AS complaint,
        max(kind IN ('bounced','failed','rejected')) AS failed
      FROM ranked WHERE n=1 GROUP BY id`,
  )
    .bind(JSON.stringify(sent))
    .all<{ id: string; complaint: number; failed: number }>();
  const byId = new Map(rows.results.map(({ id, ...issue }) => [id, issue]));
  return messages.map((message) => ({ ...message, delivery_issues: byId.get(message.id) }));
}

export async function recipientDelivery(
  env: Bindings,
  box: string,
  id: string,
  privateRecipients: boolean,
) {
  const result = await env.DB.prepare(
    ranked("o.mailbox_id=? AND o.id=?", privateRecipients) +
      " SELECT recipient,kind,smtp_code,reason,provider FROM ranked WHERE n=1 ORDER BY recipient,kind",
  )
    .bind(box, id)
    .all<{
      recipient: string;
      kind: string;
      smtp_code: string | null;
      reason: string | null;
      provider: string;
    }>();
  return result.results;
}
