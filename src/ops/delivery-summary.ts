import type { Bindings } from "../env";

// Only summarize recipients visible in the shared Sent copy. A later complaint survives delivery.
const ranked = (scope: string) => `WITH visible AS (
  SELECT o.id,e.recipient,e.kind,e.at,e.event_id FROM outbox o JOIN delivery_events e ON e.provider=o.provider
  AND e.domain=substr(o.from_addr,instr(o.from_addr,'@')+1) AND e.provider_id=trim(o.provider_id,'<>')
  WHERE ${scope} AND e.recipient IN
    (SELECT lower(value) FROM json_each(o.letter,'$.to') UNION SELECT lower(value) FROM json_each(o.letter,'$.cc'))
), ranked AS (
  SELECT id,kind,row_number() OVER (PARTITION BY id,recipient,(kind='complained')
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
