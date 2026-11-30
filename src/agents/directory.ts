import { removeBoxStatements } from "../person-purge";
import { domainInfo, domains } from "./directory-status";
import { mappings, mailboxIdentities } from "../ops/identities";
import { offboard } from "../ops/offboard";
import { grantDirectory } from "./grant-directory";
import { ulid } from "ulid";
import { type Bindings, Problem, requireValue } from "../env";
import { administrator } from "../ops/access";
import { people } from "../ops/people";
import { operatingLimits } from "../ops/budgets";
import { chainSql, type Credential } from "./grants";
import { address, domainName } from "../address";
import { writesOn } from "../ops/budgets";
// Directory changes can grant access to future mailboxes. Only an unrestricted instance administrator may make them.
export const liveAdmin =
  chainSql +
  " SELECT 1 WHERE " +
  writesOn +
  " AND EXISTS(SELECT 1 FROM ancestors WHERE parent IS NULL) AND NOT EXISTS(SELECT 1 FROM ancestors a JOIN users u ON a.actor=u.id WHERE a.revoked IS NOT NULL OR a.expires<=? OR a.actor!=? OR a.audience!=? OR a.boxes IS NOT NULL OR u.disabled_at IS NOT NULL OR u.role NOT IN ('admin','owner') OR NOT EXISTS(SELECT 1 FROM json_each(a.scopes) WHERE value='admin') OR EXISTS(SELECT 1 FROM grant_policies p WHERE p.grant_id=a.id AND (p.send_mode!='allow' OR p.review_egress=1 OR p.recipients IS NOT NULL OR p.daily_cap IS NOT NULL)))";
export async function directory(
  env: Bindings,
  c: Credential,
  name: string,
  args: Record<string, unknown>,
  dry: boolean,
) {
  if (name.startsWith("grant_") || name.startsWith("token_"))
    return grantDirectory(env, c, name, args, dry);
  administrator(c.user);
  if (c.boxes !== null) throw new Problem(403, "Instance-wide administrator grant required");
  const read = readDirectory(env, c, name, args);
  if (read) return read;
  const id = ulid(),
    actor = c.user.id,
    guard = [c.grant, Date.now(), actor, c.audience];
  if (
    !(await env.DB.prepare(liveAdmin)
      .bind(...guard)
      .first())
  )
    throw new Problem(403, "Unrestricted administrator grant required");
  if (name === "identity_create") return assignIdentity(env, c, args, dry, guard);
  if (name === "user_remove") return removeUser(env, c, args, dry);
  if (name === "domain_remove" || name === "mailbox_delete")
    return removeEntry(env, c, name, args, dry, guard);
  return createEntry(env, c, { actor, id, guard }, name, args, dry);
}
function readDirectory(env: Bindings, c: Credential, name: string, args: Record<string, unknown>) {
  if (name === "settings_get")
    return operatingLimits(env, c.user).then(({ policy, alerts }) => ({
      policy,
      alerts,
      sending_identities: mappings(env),
    }));
  if (name === "audit_instance_list") return directoryAudit(env, c);
  if (name === "domain_status") return domainInfo(env, c, domainName(args.name));
  if (name === "user_list") return people(env, c.user);
  if (name === "domain_list") return domains(env, c);
  return undefined;
}
async function createEntry(
  env: Bindings,
  c: Credential,
  run: Insert,
  name: string,
  args: Record<string, unknown>,
  dry: boolean,
) {
  const { id } = run;
  const target = targetValue(name, args);
  const tx = await directoryInsert(env, run, name, args);
  await availableTarget(env, name, target);
  const status = name === "domain_add" ? await domainInfo(env, c, target) : undefined;
  if (dry) return { would_create: true, ...(status ? { status } : {}) };
  const audit = ulid();
  tx.push(...directoryRecord(env, c, audit, name, target, id));
  const [first] = await env.DB.batch(tx).catch((error: unknown) => {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message))
      throw existing(name);
    throw error;
  });

  if (!first.meta.changes) throw new Problem(409, "Permission or directory entry changed");
  return directoryOutcome(env, c, { name, target, id, attached: !!args.mailbox, status });
}
async function directoryOutcome(
  env: Bindings,
  c: Credential,
  result: {
    name: string;
    target: string;
    id: string;
    attached: boolean;
    status?: Awaited<ReturnType<typeof domainInfo>>;
  },
) {
  const { name, target, id, attached, status } = result;
  if (name === "mailbox_create") {
    const identities = await mailboxIdentities(env, c.user, id);
    return {
      id,
      address: target,
      local_delivery: true,
      send_from: identities[0]?.from ?? null,
      sending_domains: [...new Set(mappings(env).map((entry) => address(entry.from).host))],
      ...(!identities.length
        ? { warning: "External sending requires a configured sending identity for this mailbox." }
        : {}),
    };
  }
  if (name === "user_add")
    return {
      id,
      email: target,
      sign_in: c.audience,
      next_steps: attached
        ? ["Allow this email through Cloudflare Access and share the sign-in link."]
        : [
            "Grant access to a mailbox before sharing the sign-in link.",
            "Allow this email through Cloudflare Access.",
          ],
    };
  return { id, status };
}
type Insert = { actor: string; id: string; guard: (string | number)[] };
async function directoryInsert(
  env: Bindings,
  run: Insert,
  name: string,
  args: Record<string, unknown>,
) {
  const { actor, id, guard } = run,
    db = env.DB,
    gate = " WHERE EXISTS(" + liveAdmin + ")";
  if (name === "domain_add")
    return [
      db
        .prepare("INSERT INTO domains SELECT ?,?,?" + gate)
        .bind(id, domainName(args.name), actor, ...guard),
    ];
  if (name === "user_add") {
    const box = args.mailbox === undefined ? null : await selectedBox(env, args.mailbox);
    return [
      db.prepare("INSERT INTO users(id,role) SELECT ?,'member'" + gate).bind(id, ...guard),
      db
        .prepare("INSERT INTO user_emails SELECT ?,id FROM users WHERE id=?")
        .bind(address(args.email).canonical, id),
      ...(box
        ? [
            db
              .prepare("INSERT INTO mailbox_members SELECT ?,id,? FROM users WHERE id=?")
              .bind(box.id, memberRole(args.member_role), id),
          ]
        : []),
    ];
  }
  const a = address(args.address),
    title = requireValue(args.name, 120);
  const zone = await db
    .prepare("SELECT id FROM domains WHERE name=?")
    .bind(a.host)
    .first<string>("id");
  if (!zone) throw new Problem(400, "Add the mailbox domain first");
  const member =
    args.member === undefined
      ? null
      : await db
          .prepare(
            "SELECT u.id FROM users u JOIN user_emails e ON e.user_id=u.id WHERE e.email=? AND u.disabled_at IS NULL",
          )
          .bind(address(args.member).canonical)
          .first<string>("id");
  if (args.member !== undefined && !member) throw new Problem(404, "Member sign-in unavailable");
  const role = member && member !== actor ? memberRole(args.member_role) : null;
  return [
    db
      .prepare("INSERT INTO mailboxes SELECT ?,?,?,?,?" + gate)
      .bind(id, zone, a.original, title, actor, ...guard),
    db
      .prepare("INSERT INTO mailbox_members SELECT id,?,'owner' FROM mailboxes WHERE id=?")
      .bind(actor, id),
    db
      .prepare("INSERT INTO addresses SELECT ?,?,id,'primary' FROM mailboxes WHERE id=?")
      .bind(a.canonical, a.original, id),
    ...(member && role
      ? [
          db
            .prepare("INSERT INTO mailbox_members SELECT id,?,? FROM mailboxes WHERE id=?")
            .bind(member, role, id),
        ]
      : []),
  ];
}

function memberRole(value: unknown) {
  if (value === undefined) return "reader";
  if (value === "reader" || value === "editor" || value === "owner") return value;
  throw new Problem(400, "Choose a member role of reader, editor or owner");
}
async function selectedBox(env: Bindings, value: unknown) {
  const raw = requireValue(value, 320);
  const key = raw.includes("@") ? address(raw).canonical : raw.toUpperCase();
  const row = await env.DB.prepare(
    "SELECT b.id,b.address FROM mailboxes b WHERE b.id=? OR b.id=(SELECT mailbox_id FROM addresses WHERE canonical=?)",
  )
    .bind(key, key)
    .first<{ id: string; address: string }>();
  if (!row) throw new Problem(404, "Mailbox unavailable");
  return row;
}
function targetValue(name: string, args: Record<string, unknown>) {
  if (name === "domain_add") return domainName(args.name);
  return address(name === "user_add" ? args.email : args.address).canonical;
}
function existing(name: string) {
  return new Problem(
    409,
    name === "domain_add"
      ? "Domain already exists"
      : name === "user_add"
        ? "Sign-in email already exists"
        : "Mailbox address already exists",
  );
}
async function availableTarget(env: Bindings, name: string, target: string) {
  const tables =
    name === "domain_add"
      ? "domains WHERE name=?"
      : name === "user_add"
        ? "user_emails WHERE email=?"
        : "addresses WHERE canonical=?";
  if (
    await env.DB.prepare("SELECT 1 FROM " + tables)
      .bind(target)
      .first()
  )
    throw existing(name);
}
function directoryRecord(
  env: Bindings,
  c: Credential,
  id: string,
  op: string,
  target: string,
  objectId: string,
) {
  return [
    env.DB.prepare("INSERT INTO agent_audit SELECT ?,?,?,NULL,?,?,1 WHERE changes()=1").bind(
      id,
      c.grant,
      c.user.id,
      op,
      Date.now(),
    ),
    env.DB.prepare(
      "INSERT INTO agent_audit_targets SELECT id,?,? FROM agent_audit WHERE id=?",
    ).bind(target, objectId, id),
  ];
}
function directoryAudit(env: Bindings, c: Credential) {
  return env.DB.prepare(`SELECT a.id,a.op,a.at,a.grant_id,a.actor,t.target,t.object_id
    FROM agent_audit a JOIN agent_audit_targets t ON t.audit_id=a.id
    WHERE a.actor=? AND a.mailbox_id IS NULL ORDER BY a.at DESC,a.id DESC LIMIT 100`)
    .bind(c.user.id)
    .all()
    .then((result) => result.results);
}
async function removeUser(
  env: Bindings,
  c: Credential,
  args: Record<string, unknown>,
  dry: boolean,
) {
  const email = address(args.email).canonical;
  const plan = await offboard(env, c.user, { email, dry_run: true });
  if (dry) return plan;
  const result = await offboard(env, c.user, { email, confirm: args.confirm });
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO agent_audit SELECT ?,?,?,NULL,'user_remove',?,1 ON CONFLICT DO NOTHING",
    ).bind(result.id, c.grant, c.user.id, Date.now()),
    env.DB.prepare(
      "INSERT INTO agent_audit_targets SELECT id,?,? FROM agent_audit WHERE id=? ON CONFLICT DO NOTHING",
    ).bind(email, plan.id, result.id),
  ]);
  return result;
}
async function removeEntry(
  env: Bindings,
  c: Credential,
  op: string,
  args: Record<string, unknown>,
  dry: boolean,
  guard: (string | number)[],
) {
  const domain = op === "domain_remove" ? domainName(args.name) : "";
  const box = domain ? null : await selectedBox(env, args.mailbox);
  const target = box?.id ?? domain;
  if (!dry && args.confirm !== target)
    throw new Problem(400, "Confirm the selected directory entry");
  const selection = box
    ? "SELECT id FROM mailboxes b WHERE b.id=? AND NOT EXISTS(SELECT 1 FROM messages WHERE mailbox_id=b.id) AND NOT EXISTS(SELECT 1 FROM drafts WHERE mailbox_id=b.id) AND NOT EXISTS(SELECT 1 FROM outbox WHERE mailbox_id=b.id)"
    : "SELECT id FROM domains d WHERE d.name=? AND NOT EXISTS(SELECT 1 FROM mailboxes WHERE domain_id=d.id)";
  const row = await env.DB.prepare(selection).bind(target).first<string>("id");
  if (!row)
    throw new Problem(
      409,
      "Directory entry is unavailable or still contains mailboxes, messages or drafts",
    );
  if (dry) return { would_remove: target, id: row };
  const audit = ulid();
  const db = env.DB;
  const [journal] = await db
    .batch([
      db
        .prepare(
          "INSERT INTO agent_audit SELECT ?,?,?,NULL,?,?,1 WHERE EXISTS(" +
            selection +
            ") AND EXISTS(" +
            liveAdmin +
            ")",
        )
        .bind(audit, c.grant, c.user.id, op, Date.now(), target, ...guard),
      db
        .prepare("INSERT INTO agent_audit_targets SELECT id,?,? FROM agent_audit WHERE id=?")
        .bind(box?.address ?? domain, row, audit),
      ...(box
        ? removeBoxStatements(db, row, audit)
        : [
            db
              .prepare(
                "DELETE FROM domain_admins WHERE domain_id=? AND EXISTS(SELECT 1 FROM agent_audit WHERE id=?)",
              )
              .bind(row, audit),
            db
              .prepare(
                "DELETE FROM unknown_recipient_policy WHERE domain_id=? AND EXISTS(SELECT 1 FROM agent_audit WHERE id=?)",
              )
              .bind(row, audit),
            db
              .prepare(
                "DELETE FROM domains WHERE id=? AND EXISTS(SELECT 1 FROM agent_audit WHERE id=?)",
              )
              .bind(row, audit),
          ]),
    ])
    .catch((error: unknown) => {
      if (error instanceof Error && /FOREIGN KEY constraint/i.test(error.message))
        throw new Problem(409, "Remove dependent settings before deleting this entry");
      throw error;
    });
  if (!journal.meta.changes) throw new Problem(409, "Directory entry changed");
  return { removed: true, id: row };
}

async function assignIdentity(
  env: Bindings,
  c: Credential,
  args: Record<string, unknown>,
  dry: boolean,
  guard: (string | number)[],
) {
  const box = await selectedBox(env, args.mailbox);
  const from = address(args.from).canonical;
  if (!mappings(env).some((entry) => entry.from === from))
    throw new Problem(
      400,
      "Choose an approved sending address from settings_get. The operator can onboard and bind additional addresses.",
    );
  const audit = ulid();
  if (dry) return { would_assign: true, from, reply_to: box.address };
  const [assigned] = await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO mailbox_sending_identities SELECT id,? FROM mailboxes WHERE id=? AND EXISTS(" +
        liveAdmin +
        ") ON CONFLICT DO NOTHING",
    ).bind(from, box.id, ...guard),
    ...directoryRecord(env, c, audit, "identity_create", from, box.id),
  ]);
  return { from, reply_to: box.address, changed: !!assigned.meta.changes };
}
