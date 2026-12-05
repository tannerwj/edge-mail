import { mkdirSync, writeFileSync, renameSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";
import { api, pages } from "./cloud-cli.mjs";

const fields = (row, keys) =>
  Object.fromEntries(keys.filter((k) => row[k] !== undefined).map((k) => [k, row[k]]));
const dnsFields = [
  "type",
  "name",
  "content",
  "ttl",
  "priority",
  "proxied",
  "data",
  "settings",
  "tags",
  "comment",
];
const ruleFields = ["name", "priority", "enabled", "matchers", "actions"];
export function inventory(scope) {
  const zone = ["--zone", scope.zone];
  let rows;
  if (scope.kind === "dns") {
    rows = scope.names.flatMap((name) =>
      pages(["dns", "records", "list", ...zone, "--name", name]).filter((r) =>
        scope.types.includes(r.type),
      ),
    );
  } else if (scope.kind === "catch-all")
    rows = [api("email-routing", "rules", "catch-all", "get", ...zone)];
  else
    rows = pages(["email-routing", "rules", "list-account", ...zone]).filter((r) =>
      r.matchers.some((m) => m.type === "literal" && m.value?.toLowerCase() === scope.address),
    );
  return rows.map((r) => ({
    id: scope.kind === "catch-all" ? "catch-all" : r.id || r.tag,
    body: fields(r, scope.kind === "dns" ? dnsFields : ruleFields),
  }));
}
const sorted = (rows) => [...rows].sort((a, b) => a.id.localeCompare(b.id));
export function changeSet(before, after) {
  const ids = new Set([...before, ...after].map((r) => r.id));
  return Array.from(ids, (id) => ({
    id,
    before: before.find((r) => r.id === id)?.body ?? null,
    after: after.find((r) => r.id === id)?.body ?? null,
  })).filter((c) => !equal(c.before, c.after));
}
export function recorded(scope, apply) {
  const before = inventory(scope),
    dir = ".wrangler/routes";
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = dir + "/" + scope.domain + "-" + randomUUID() + ".json";
  const save = (data) => {
    const next = path + ".tmp";
    writeFileSync(next, JSON.stringify(data, null, 2), { mode: 0o600 });
    renameSync(next, path);
  };
  const journal = { version: 1, scope, before, after: null };
  save(journal);
  console.log("Routing journal " + path);
  const value = apply();
  const complete = (result) => {
    save({ ...journal, after: inventory(scope) });
    return result;
  };
  return value instanceof Promise ? value.then(complete) : complete(value);
}
export function reversal(journal, live) {
  if (!journal.after)
    throw Error("Incomplete apply. Inspect the saved before state and live records.");
  if (
    equal(
      sorted(live).map((x) => x.body),
      sorted(journal.before).map((x) => x.body),
    )
  )
    return [];
  const changes = changeSet(journal.before, journal.after).reverse();
  // A resumed undo may have already restored a deleted record with a fresh provider ID.
  const remaining = changes.filter((c) => {
    const row = live.find((r) => r.id === c.id)?.body ?? null;
    if (equal(row, c.before) || (!c.after && live.some((r) => equal(r.body, c.before))))
      return false;
    if (!equal(row, c.after)) throw Error("Live record changed since apply: " + c.id);
    return true;
  });
  for (const row of live) {
    if (
      !journal.after.some((r) => r.id === row.id) &&
      !journal.before.some((r) => equal(r.body, row.body))
    )
      throw Error("Unexpected live record in the rollback scope: " + row.id);
  }
  return remaining;
}
export function inverseArgs(scope, change) {
  const prefix = scope.kind === "dns" ? ["dns", "records"] : ["email-routing", "rules"];
  const zone = ["--zone", scope.zone];
  if (scope.kind === "catch-all")
    return [...prefix, "catch-all", "update", ...zone, "--body", JSON.stringify(change.before)];
  if (!change.before) return [...prefix, "delete", change.id, ...zone, "--force"];
  const verb = change.after ? ["update", change.id] : ["create"];
  return [...prefix, ...verb, ...zone, "--body", JSON.stringify(change.before)];
}
