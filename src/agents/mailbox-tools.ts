import { guard, liveWrite } from "./audit";
import type { Credential } from "./grants";
import { Problem, type Bindings, requireValue } from "../env";
import { writable } from "../ops/access";
import { listRules } from "../ops/rule-definitions";
import { ruleChange } from "../ops/rules";
import { mailboxIdentities, saveSignature } from "../ops/identities";
import { ulid } from "ulid";

type Args = Record<string, unknown>;

async function labels(
  env: Bindings,
  c: Credential,
  box: string,
  op: string,
  args: Args,
  dry: boolean,
) {
  if (op === "label_list") {
    const rows =
      await env.DB.prepare(`SELECT n.label,count(l.message_id) count FROM mailbox_labels n
      LEFT JOIN message_labels l ON l.mailbox_id=n.mailbox_id AND l.label=n.label
      WHERE n.mailbox_id=? GROUP BY n.label ORDER BY n.label LIMIT 300`)
        .bind(box)
        .all();
    return rows.results;
  }
  const label = requireValue(args.label, 80).trim();
  if (!label || /[\p{Cc}]/u.test(label)) throw new Problem(400, "Choose a valid label name");
  const gate = writable + " AND EXISTS(" + liveWrite + ")";
  const scope = [c.user.id, box, ...guard(c, box)];
  if (
    !(await env.DB.prepare(gate)
      .bind(...scope)
      .first())
  )
    throw new Problem(403, "Mailbox editor required");
  if (dry) return { would_apply: op, label };
  const create = op === "label_create";
  const stmt = create
    ? env.DB.prepare(
        "INSERT INTO mailbox_labels SELECT id,? FROM (" +
          gate +
          ") WHERE true ON CONFLICT DO NOTHING",
      ).bind(label, ...scope)
    : env.DB.prepare(
        "DELETE FROM mailbox_labels WHERE mailbox_id IN (" + gate + ") AND label=?",
      ).bind(...scope, label);
  const audit = ulid();
  const [row] = await env.DB.batch([
    stmt,
    ...(create
      ? []
      : [
          env.DB.prepare(
            "DELETE FROM message_labels WHERE mailbox_id=? AND label=? AND changes()=1",
          ).bind(box, label),
        ]),
    env.DB.prepare("INSERT INTO agent_audit SELECT ?,?,?,?,?,?,1 WHERE EXISTS(" + gate + ")").bind(
      audit,
      c.grant,
      c.user.id,
      box,
      op,
      Date.now(),
      ...scope,
    ),
    env.DB.prepare(
      "INSERT INTO agent_audit_targets SELECT id,?,? FROM agent_audit WHERE id=?",
    ).bind(label, box, audit),
  ]);
  return { label, changed: !!row.meta.changes, audit_id: audit };
}
export function isMailboxTool(op: string) {
  return /^(label|signature|vacation)_/.test(op);
}
export async function mailboxTool(
  env: Bindings,
  c: Credential,
  box: string,
  op: string,
  args: Args,
  dry: boolean,
) {
  if (op.startsWith("label_")) return labels(env, c, box, op, args, dry);
  if (op === "signature_list") return mailboxIdentities(env, c.user, box);
  if (op === "signature_set") return saveSignature(env, c.user, box, args, c, dry);
  if (op === "vacation_list") {
    return (await listRules(env, c.user, box)).filter(
      (rule) =>
        rule.scope === "mailbox" &&
        rule.document.actions.some((action) => action.kind === "auto_reply"),
    );
  }
  const id = args.id === undefined ? undefined : requireValue(args.id, 26);
  return ruleChange(
    env,
    c.user,
    box,
    id,
    {
      revision: args.revision ?? 0,
      scope: "mailbox",
      dry_run: dry,
      document: {
        name: args.name ?? "Vacation reply",
        order: 9999,
        enabled: args.enabled !== false,
        stop: false,
        condition: { field: "direction", op: "equals", value: "inbound" },
        actions: [
          {
            kind: "auto_reply",
            days: args.days,
            text: args.text,
            starts_at: args.starts_at,
            ends_at: args.ends_at,
          },
        ],
      },
    },
    { credential: c, operation: op },
  );
}
