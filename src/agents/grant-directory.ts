import { ulid } from "ulid";
import { guard as writeGuard, liveWrite } from "./audit";
import type { Credential } from "./grants";
import { Problem, type Bindings, requireValue } from "../env";
const descendants =
  "SELECT g.* FROM grant_lineage l JOIN agent_grants g ON g.id=l.leaf WHERE l.ancestor=? AND g.id!=? AND g.actor=?";
export async function grantDirectory(
  env: Bindings,
  c: Credential,
  name: string,
  args: Record<string, unknown>,
  dry: boolean,
) {
  const bind = [c.grant, c.grant, c.user.id];
  if (name === "grant_list" || name === "token_list")
    return (
      await env.DB.prepare(
        "SELECT g.id,g.name,g.parent,g.expires,g.revoked,g.scopes,g.boxes" +
          (name === "token_list"
            ? ",(SELECT max(t.last_used) FROM agent_tokens t WHERE t.grant_id=g.id) AS last_used"
            : "") +
          " FROM (" +
          descendants +
          ") g " +
          (name === "token_list"
            ? "WHERE EXISTS(SELECT 1 FROM agent_tokens t WHERE t.grant_id=g.id) "
            : "") +
          "ORDER BY created DESC LIMIT 200",
      )
        .bind(...bind)
        .all()
    ).results;
  const target = requireValue(args.id, 26);
  const condition = "id IN(SELECT id FROM (" + descendants + ")) AND id=? AND revoked IS NULL";
  const row = await env.DB.prepare("SELECT id FROM agent_grants WHERE " + condition)
    .bind(...bind, target)
    .first();
  if (!row) throw new Problem(404, "Delegated grant unavailable");
  if (dry) return { would_revoke: target };
  const [change] = await env.DB.batch([
    env.DB.prepare(
      "UPDATE agent_grants SET revoked=? WHERE " +
        condition +
        " AND EXISTS(" +
        liveWrite +
        ") AND EXISTS(SELECT 1 FROM users WHERE id=? AND disabled_at IS NULL)",
    ).bind(Date.now(), ...bind, target, ...writeGuard(c, c.boxes?.[0] || ""), c.user.id),
    env.DB.prepare("INSERT INTO agent_audit SELECT ?,?,?,NULL,?,?,1 WHERE changes()=1").bind(
      ulid(),
      c.grant,
      c.user.id,
      name,
      Date.now(),
    ),
  ]);
  if (!change.meta.changes) throw new Problem(409, "Grant changed");
  return { revoked: true };
}
